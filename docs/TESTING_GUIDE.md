# Testing Guide - Password Change & RBAC Features

## Quick Testing Checklist

### 1. Password Change Feature

#### Test as Receptionist
1. **Login as Receptionist**
   - Navigate to `/admin`
   - Login with receptionist credentials

2. **Access Profile**
   - Click "Profile & Password" in sidebar
   - Should see profile information and password change form

3. **Test Validation**
   - Try submitting with empty fields → Should show "All fields are required"
   - Enter current password
   - Enter short new password (less than 6 chars) → Should show "New password must be at least 6 characters"
   - Enter different passwords in New/Confirm → Should show "New passwords do not match"

4. **Test Incorrect Current Password**
   - Current Password: `wrong_password`
   - New Password: `newpass123`
   - Confirm: `newpass123`
   - Submit → Should show "The current password is incorrect"

5. **Test Successful Change**
   - Current Password: (correct current password)
   - New Password: `newpass123`
   - Confirm: `newpass123`
   - Submit → Should show success toast "Password changed successfully"
   - Form should clear
   - Logout and login with new password to verify

#### Test as Studio Owner
1. Studio Owner should NOT have direct access to Profile view
2. Owner can change password through backend API if needed
3. Owner has access to all other features

---

### 2. Role-Based Access Control

#### Receptionist Access Test
Login as Receptionist and verify:

✅ **Can Access:**
- Dashboard
- Bookings (view, create, edit, cannot delete)
- Daily Finance (today's summary only)
- Activity Log
- Customers
- Profile & Password

❌ **Cannot Access:**
- Finance & Reports (full access)
- Packages
- Gallery
- Settings

**Specific Tests:**
1. Verify sidebar does NOT show Finance, Packages, Gallery, Settings
2. Try to manually navigate to `/admin?tab=Settings` → Should not render
3. Try API call to owner endpoint with receptionist token → Should return 403

#### Studio Owner Access Test
Login as Studio Owner and verify:

✅ **Can Access:**
- Dashboard
- Bookings (full access including delete)
- Finance & Reports (full historical access)
- Packages (create, edit, delete)
- Gallery (upload, edit, delete)
- Activity Log
- Customers
- Settings (all settings)

❌ **Cannot Access:**
- Profile & Password (this is Receptionist-only UI)

**Note:** Owner can change password via API endpoint if needed in future.

---

### 3. Backend API Protection

Use Postman or browser dev tools to test:

#### Get Receptionist Token
```bash
POST /api/admin/auth
Content-Type: application/json

{
  "role": "receptionist",
  "passcode": "YOUR_RECEPTIONIST_PIN"
}
```

Save the returned token.

#### Test Owner-Only Endpoints with Receptionist Token
Should all return 403 Forbidden:

```bash
# Try to delete booking
DELETE /api/admin/bookings/1
Authorization: Bearer {receptionist_token}
# Expected: 403

# Try to update settings
PUT /api/admin/settings
Authorization: Bearer {receptionist_token}
Content-Type: application/json
{ "dailyLimit": 5 }
# Expected: 403

# Try to create package
POST /api/admin/packages
Authorization: Bearer {receptionist_token}
Content-Type: application/json
{ "name": "Test", "price": 1000 }
# Expected: 403
```

#### Test Allowed Endpoints with Receptionist Token
Should all work:

```bash
# View bookings
GET /api/admin/bookings
Authorization: Bearer {receptionist_token}
# Expected: 200 OK

# Create booking
POST /api/admin/bookings
Authorization: Bearer {receptionist_token}
Content-Type: application/json
{ ... booking data ... }
# Expected: 200 OK

# Change password
POST /api/admin/profile/change-password
Authorization: Bearer {receptionist_token}
Content-Type: application/json
{
  "current_password": "current",
  "new_password": "newpass123",
  "new_password_confirmation": "newpass123"
}
# Expected: 200 OK
```

---

### 4. Daily Finance View Test

#### As Receptionist
1. Click "Daily Finance" in sidebar
2. Should see:
   - Total revenue for today only
   - Number of bookings today
   - Pending bookings count
   - Confirmed bookings count
   - Today's bookings list

3. Should NOT see:
   - Historical revenue charts
   - Monthly/yearly analytics
   - Full payment ledger
   - Export functionality

#### As Owner
1. Click "Finance & Reports" in sidebar
2. Should see:
   - Full revenue reports
   - Monthly/yearly analytics
   - Revenue by period graphs
   - Full payment ledger
   - Export functionality

---

### 5. Activity Log Test

Both Receptionist and Owner should:
1. Access Activity Log from sidebar
2. See all system activities:
   - User sign-ins
   - Booking changes
   - Payment records
   - Setting updates
   - **Password changes** (verify this appears after changing password)

Filter and search should work for both roles.

---

### 6. Edge Cases to Test

#### Multi-Device Login
1. Login as receptionist on Device A
2. Login as owner on Device B
3. Verify role-specific features on each device
4. Change password on Device A
5. Device A should still work
6. Try to login on Device C with old password → Should fail
7. Login on Device C with new password → Should work

#### Session Expiry
1. Login as receptionist
2. Wait for token to expire (or manually delete from backend)
3. Try to change password → Should redirect to login
4. Login again and retry → Should work

#### Network Errors
1. Start password change
2. Disable network mid-request
3. Should show error message
4. Re-enable network and retry → Should work

---

### 7. Database Verification

After password change, verify in database:

```sql
-- Check password hash changed
SELECT username, password, role, updated_at 
FROM users 
WHERE role = 'receptionist';

-- Check activity log
SELECT * 
FROM activity_logs 
WHERE action = 'PASSWORD_CHANGED' 
ORDER BY created_at DESC 
LIMIT 5;
```

---

## Expected Results Summary

### Password Change
- ✅ All roles can change their own password
- ✅ Current password must be correct
- ✅ New password minimum 6 characters
- ✅ Passwords must match
- ✅ Activity logged
- ✅ Form clears on success
- ✅ Toast notification shown

### RBAC
- ✅ Receptionist sees limited sidebar
- ✅ Owner sees full sidebar
- ✅ Backend enforces role restrictions (403 for unauthorized)
- ✅ Frontend hides unavailable features
- ✅ API calls respect role permissions

### Security
- ✅ Tokens validated on every request
- ✅ 401 on expired/invalid token
- ✅ 403 on insufficient permissions
- ✅ Activity logged for sensitive actions
- ✅ Password hashed with bcrypt
- ✅ No role information leaked in errors

---

## Troubleshooting

### Password change fails with "INVALID_PASSWORD"
- Verify you're using the correct current password
- Check if password was recently changed in another session
- Try logging out and back in

### Role features not appearing
- Clear browser cache
- Logout and login again
- Check user role in database
- Verify token hasn't expired

### 403 Errors in browser console
- This is expected when frontend tries owner endpoint as receptionist
- Backend is correctly blocking unauthorized access
- Verify no actual functionality is broken

---

## Automated Testing (Future)

Consider adding:
- PHPUnit tests for ProfileController
- Jest/React Testing Library tests for password form
- E2E tests with Cypress/Playwright
- Role-based integration tests

---

## Production Checklist

Before deploying to production:

- [ ] Remove role switcher UI from frontend (testing only)
- [ ] Verify all API endpoints have correct middleware
- [ ] Test with real user accounts (not just demo accounts)
- [ ] Verify activity logging works in production
- [ ] Set up monitoring for 403 errors (potential attack attempts)
- [ ] Document password reset process for users who forget
- [ ] Configure Laravel queue for activity log (if high traffic)
- [ ] Rate limiting on password change endpoint (prevent brute force)
- [ ] Consider adding password strength meter
- [ ] Consider requiring password change on first login

---

## Additional Resources

- **Full RBAC Documentation:** See `docs/ROLE_BASED_ACCESS_CONTROL.md`
- **API Documentation:** See backend route definitions in `backend/routes/api.php`
- **Frontend Component:** See `frontend/components/features/admin/AdminDashboard.tsx`
