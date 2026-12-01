import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { supabase } from '../../../lib/supabaseAdmin';

const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'admin-secret-key-change-in-production';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

// Production security check
if (process.env.NODE_ENV === 'production' && ADMIN_JWT_SECRET === 'admin-secret-key-change-in-production') {
  throw new Error('CRITICAL: Default admin JWT secret detected in production. Set ADMIN_JWT_SECRET environment variable.');
}

async function findAdmin(email) {
  const { data, error } = await supabase
    .from('admin_users')
    .select('*')
    .eq('email', email.toLowerCase())
    .eq('is_active', true)
    .single();
  if (error || !data) return null;
  return data;
}

// Persistent rate limiting via Supabase — survives server restarts and multi-instance deploys
async function checkRateLimit(email) {
  const { data } = await supabase
    .from('admin_login_attempts')
    .select('attempts, locked_at, last_attempt')
    .eq('email', email.toLowerCase())
    .single();

  if (!data) return { allowed: true };

  if (data.locked_at) {
    const lockedMs = new Date(data.locked_at).getTime();
    if (Date.now() - lockedMs < LOCKOUT_MINUTES * 60 * 1000) {
      return { allowed: false, reason: `Account locked for ${LOCKOUT_MINUTES} minutes due to too many failed attempts.` };
    }
    // Lockout expired — clear it
    await supabase.from('admin_login_attempts').delete().eq('email', email.toLowerCase());
    return { allowed: true };
  }

  if (data.attempts >= MAX_LOGIN_ATTEMPTS) {
    await supabase.from('admin_login_attempts')
      .update({ locked_at: new Date().toISOString() })
      .eq('email', email.toLowerCase());
    return { allowed: false, reason: `Too many login attempts. Account locked for ${LOCKOUT_MINUTES} minutes.` };
  }

  return { allowed: true };
}

async function logFailedAttempt(email, ip) {
  const email_lc = email.toLowerCase();
  const { data } = await supabase
    .from('admin_login_attempts')
    .select('attempts')
    .eq('email', email_lc)
    .single();

  const attempts = (data?.attempts || 0) + 1;
  const locked_at = attempts >= MAX_LOGIN_ATTEMPTS ? new Date().toISOString() : null;

  await supabase.from('admin_login_attempts').upsert({
    email: email_lc,
    attempts,
    locked_at,
    last_attempt: new Date().toISOString(),
  }, { onConflict: 'email' });

  console.warn(`[ADMIN_SECURITY] Failed login attempt ${attempts}/${MAX_LOGIN_ATTEMPTS} for ${email} from ${ip}`);
}

async function clearAttempts(email) {
  await supabase.from('admin_login_attempts').delete().eq('email', email.toLowerCase());
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { email, password } = req.body;
    const clientIP = req.headers['x-forwarded-for'] || req.connection.remoteAddress || 'unknown';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Check rate limiting (persistent — survives restarts)
    const rateLimitCheck = await checkRateLimit(email);
    if (!rateLimitCheck.allowed) {
      console.warn(`[ADMIN_SECURITY] Rate limit exceeded for ${email} from ${clientIP}`);
      return res.status(429).json({ error: rateLimitCheck.reason });
    }

    // Find admin in Supabase
    const admin = await findAdmin(email);
    if (!admin) {
      await logFailedAttempt(email, clientIP);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isValidPassword = await bcrypt.compare(password, admin.password_hash);
    if (!isValidPassword) {
      await logFailedAttempt(email, clientIP);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Clear failed attempts on successful login
    await clearAttempts(email);

    // Update last_login
    await supabase.from('admin_users').update({ last_login: new Date().toISOString() }).eq('id', admin.id);

    console.log(`[ADMIN_SECURITY] Successful login for ${email} from ${clientIP} at ${new Date().toISOString()}`);

    // Create JWT token
    const token = jwt.sign(
      { 
        adminId: admin.id,
        email: admin.email,
        role: admin.role,
        name: admin.name,
        loginTime: Date.now(),
        ip: clientIP
      },
      ADMIN_JWT_SECRET,
      { expiresIn: '8h' }
    );

    const isProduction = process.env.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', 
      `admin_token=${token}; HttpOnly; ${isProduction ? 'Secure;' : ''} SameSite=Strict; Max-Age=28800; Path=/`
    );

    res.status(200).json({
      success: true,
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role
      },
      token,
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}