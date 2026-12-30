/**
 * FoodShare Automated QA, Functional & Defensive Security Test Suite
 * Verifies: Security headers, Authentication, JWT revocation, RBAC, IDOR/Ownership,
 * SQLi parameterization, Privacy masking, Input validation, QR integrity,
 * Business logic state guards, Upload validation, and CSV export safety.
 *
 * Run against a live server on http://localhost:5000:
 *   node tests/qa-security.test.js
 */

const BASE = process.env.TEST_API_URL || 'http://localhost:5000';

async function req(path, opts = {}) {
  const r = await fetch(BASE + path, opts);
  const text = await r.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch (_) {}
  return { status: r.status, headers: r.headers, data };
}

async function run() {
  const results = [];
  const check = (category, name, passed, detail = '') => {
    results.push({ category, name, passed: Boolean(passed), detail });
    console.log(`${passed ? 'PASS' : 'FAIL'} [${category}] ${name}${detail ? ` :: ${detail}` : ''}`);
  };

  // 1. Security Headers & Health
  const h = await req('/api/health');
  check('SEC-HDR', 'health_ok_sqlite', h.status === 200 && h.data.engine === 'sqlite', JSON.stringify(h.data));
  check('SEC-HDR', 'x_content_type_options_nosniff', h.headers.get('x-content-type-options') === 'nosniff', h.headers.get('x-content-type-options'));
  check('SEC-HDR', 'x_request_id_present', Boolean(h.headers.get('x-request-id')), h.headers.get('x-request-id'));
  check('SEC-HDR', 'x_powered_by_hidden', !h.headers.get('x-powered-by'));

  // 2. Authentication Tests
  let r = await req('/api/auth/me');
  check('AUTH', 'unauth_me_401', r.status === 401, `status=${r.status}`);
  r = await req('/api/auth/me', { headers: { Authorization: 'Bearer invalid.jwt.token' } });
  check('AUTH', 'invalid_jwt_401', r.status === 401, `status=${r.status}`);
  r = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'donor@foodshare.org', password: 'WrongPassword!' }),
  });
  check('AUTH', 'wrong_password_401', r.status === 401, `status=${r.status}`);
  r = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: "' OR 1=1 --", password: 'x' }),
  });
  check('SQLI', 'login_sqli_rejected', r.status === 400 || r.status === 401, `status=${r.status}`);

  // Login all seeded accounts
  const tok = {};
  for (const [key, email] of [
    ['donor', 'donor@foodshare.org'],
    ['bakery', 'bakery@foodshare.org'],
    ['ngo', 'ngo@foodshare.org'],
    ['anbu', 'anbu@foodshare.org'],
    ['volunteer', 'volunteer@foodshare.org'],
    ['admin', 'admin@foodshare.org'],
  ]) {
    const lr = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Password@123' }),
    });
    tok[key] = lr.data.token;
    check('AUTH', `login_${key}`, lr.status === 200 && Boolean(lr.data.token), `status=${lr.status}`);
  }

  // 3. RBAC Tests
  r = await req('/api/admin/users', { headers: { Authorization: `Bearer ${tok.donor}` } });
  check('RBAC', 'donor_blocked_from_admin_403', r.status === 403, `status=${r.status}`);
  r = await req('/api/admin/stats', { headers: { Authorization: `Bearer ${tok.ngo}` } });
  check('RBAC', 'ngo_blocked_from_admin_403', r.status === 403, `status=${r.status}`);
  r = await req('/api/donations/mine', { headers: { Authorization: `Bearer ${tok.ngo}` } });
  check('RBAC', 'ngo_blocked_from_donor_mine_403', r.status === 403, `status=${r.status}`);
  r = await req('/api/qr/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ qr_code: 'FS-4092' }),
  });
  check('RBAC', 'donor_blocked_from_qr_verify_403', r.status === 403, `status=${r.status}`);

  // 4. SQLi Resilience in Search Query
  r = await req(`/api/donations?search=${encodeURIComponent("' UNION SELECT password_hash FROM Users --")}`);
  check(
    'SQLI',
    'donation_search_sqli_safe',
    r.status === 200 && Array.isArray(r.data.donations) && r.data.donations.length === 0,
    `status=${r.status} count=${r.data.donations?.length}`
  );

  // 5. Privacy Masking Check
  r = await req('/api/donations?limit=3');
  const first = r.data.donations?.[0];
  check(
    'PRIVACY',
    'public_listing_masks_phone_and_qr',
    first && first.donor_phone === undefined && first.qr_code_value === undefined && first.address_masked === true,
    JSON.stringify({ phone: first?.donor_phone, qr: first?.qr_code_value, masked: first?.address_masked })
  );

  // 6. IDOR / Ownership Tests
  const mineRes = await req('/api/donations/mine', { headers: { Authorization: `Bearer ${tok.bakery}` } });
  const bakeryDonation = mineRes.data.donations?.find((d) => d.batch_code === 'FS-4092');
  r = await req(`/api/donations/${bakeryDonation.donation_id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ food_name: 'Hacked' }),
  });
  check('IDOR', 'donor_cannot_edit_other_donor_donation_403', r.status === 403, `status=${r.status}`);
  r = await req(`/api/qr/${bakeryDonation.donation_id}`, {
    headers: { Authorization: `Bearer ${tok.anbu}` },
  });
  check('IDOR', 'other_ngo_cannot_view_qr_403', r.status === 403, `status=${r.status}`);

  // 7. Input Validation & Unsafe URL Checks
  r = await req('/api/donations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      food_name: 'Bad Qty',
      category: 'cooked_meals',
      quantity: -5,
      quantity_unit: 'meals',
      preparation_time: new Date().toISOString(),
      expiry_time: new Date(Date.now() + 3600000).toISOString(),
      pickup_address: '123 Test St',
    }),
  });
  check('VALID', 'post_negative_qty_rejected_400', r.status === 400, `status=${r.status}`);

  r = await req('/api/donations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      food_name: 'XSS Img',
      category: 'cooked_meals',
      quantity: 5,
      quantity_unit: 'meals',
      existing_image_url: 'javascript:alert(1)',
      preparation_time: new Date().toISOString(),
      expiry_time: new Date(Date.now() + 3600000).toISOString(),
      pickup_address: '123 Test St',
      status: 'draft',
    }),
  });
  check(
    'XSS',
    'post_javascript_image_url_rejected',
    r.status === 400 || r.data?.donation?.image_url !== 'javascript:alert(1)',
    `status=${r.status} img=${r.data?.donation?.image_url}`
  );

  const donorMine = await req('/api/donations/mine', { headers: { Authorization: `Bearer ${tok.donor}` } });
  const fs4108 = donorMine.data.donations?.find((d) => d.batch_code === 'FS-4108');
  r = await req(`/api/donations/${fs4108.donation_id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: -10 }),
  });
  check('VALID', 'put_negative_qty_rejected_400', r.status === 400, `status=${r.status} err=${r.data?.error || ''}`);

  // 8. QR Verification Security Checks
  r = await req('/api/qr/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.volunteer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ qr_code: 'FS-4092', stage: 'pickup', is_manual_override: true }),
  });
  check('QR', 'manual_override_requires_reason_400', r.status === 400, `status=${r.status}`);

  r = await req('/api/qr/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.volunteer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ qr_code: 'FS-4075', stage: 'pickup', is_manual_override: true, manual_reason: 'QA test' }),
  });
  check('QR', 'expired_qr_blocked_400', r.status === 400 && r.data.outcome === 'EXPIRED', `status=${r.status} outcome=${r.data.outcome}`);

  r = await req('/api/qr/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.volunteer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ qr_code: 'FS-4101', stage: 'pickup', is_manual_override: true, manual_reason: 'Duplicate test' }),
  });
  check('QR', 'duplicate_pickup_blocked_409', r.status === 409 && r.data.outcome === 'ALREADY_USED', `status=${r.status} outcome=${r.data.outcome}`);

  r = await req('/api/qr/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.volunteer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ qr_code: 'FS-4108', stage: 'pickup', is_manual_override: true, manual_reason: 'Unapproved test' }),
  });
  check('QR', 'unapproved_donation_blocked_from_qr_verify', r.status >= 400, `status=${r.status} outcome=${r.data?.outcome || ''}`);

  // 9. Double-approve guard
  const reqsRes = await req('/api/requests', { headers: { Authorization: `Bearer ${tok.donor}` } });
  const approvedReq = reqsRes.data.requests?.find((x) => x.status === 'approved');
  r = await req(`/api/requests/${approvedReq.request_id}/respond`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'approve' }),
  });
  check('LOGIC', 'double_approve_request_blocked', r.status === 400 || r.status === 409, `status=${r.status} err=${r.data?.error || ''}`);

  // 10. File Upload Validation
  const fd = new FormData();
  fd.append('image', new Blob(['<?php echo 1; ?>'], { type: 'text/plain' }), 'shell.php');
  r = await req('/api/ai/recognize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.donor}` },
    body: fd,
  });
  check(
    'UPLOAD',
    'reject_non_image_upload_400',
    r.status === 400,
    `status=${r.status} err=${r.data?.error || ''}`
  );

  // 11. CSV Formula Injection Check
  r = await req('/api/donations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.donor}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      food_name: '=SUM(1,2)',
      category: 'cooked_meals',
      quantity: 2,
      quantity_unit: 'meals',
      preparation_time: new Date().toISOString(),
      expiry_time: new Date(Date.now() + 3600000).toISOString(),
      pickup_address: '123 Formula Test St',
      status: 'draft',
    }),
  });
  const csvRes = await req('/api/admin/reports/export', {
    headers: { Authorization: `Bearer ${tok.admin}` },
  });
  const csvSafe = csvRes.status === 200 && !String(csvRes.data).includes('"=SUM(1,2)"');
  check('CSV-INJ', 'csv_formula_neutralized', csvSafe, csvSafe ? 'neutralized' : 'raw "=SUM(1,2)" found in CSV!');

  // 12. JWT Token Revocation on Logout
  await req('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${tok.anbu}` } });
  r = await req('/api/auth/me', { headers: { Authorization: `Bearer ${tok.anbu}` } });
  check('AUTH', 'revoked_token_rejected_after_logout_401', r.status === 401, `status=${r.status}`);

  const failed = results.filter((x) => !x.passed);
  console.log(`\n=== SUMMARY: ${results.length - failed.length}/${results.length} PASSED (${failed.length} FAILED) ===`);
  if (failed.length) {
    failed.forEach((f) => console.log(`  -> FAILED [${f.category}] ${f.name}: ${f.detail}`));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('TEST RUNNER ERROR:', err);
  process.exit(1);
});
