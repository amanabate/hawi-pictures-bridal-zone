# Role-Based Access Control (RBAC) System

## Overview
Hawi Pictures & Bridal Zone implements a comprehensive role-based access control system that separates permissions between three user roles: **Studio Owner** (Admin), **Receptionist**, and **Staff**.

## User Roles

### 1. Studio Owner (Admin)
**Backend Role:** `owner`  
**Display Label:** `Studio Owner`

The Studio Owner has full administrative access to all features:

#### Sidebar Access
- 📊 Dashboard
- 📄 Bookings
- 💰 Finance & Reports (Full Access)
- 📦 Packages
- 🖼️ Gallery
- 📋 Activity Log
- 👥 Customers
- ⚙️ Settings

#### Exclusive Permissions
- **Finance:** Full revenue reports, payment ledger, monthly/yearly analytics
- **Packages:** Create, edit, delete packages
- **Gallery:** Upload, edit, delete gallery images
- **Settings:**
  - Booking policies (minimum days ahead, period end times)
  - Daily booking capacity limits
  - Close/reopen specific dates
  - Studio contact information (phone numbers)
  - Payment methods and deposit accounts
- **Bookings:** Can delete bookings
- **Backend Override:** Can exceed daily capacity (but cannot book past dates)

---

### 2. Receptionist
**Backend Role:** `receptionist`  
**Display Label:** `Receptionist`

Receptionists have operational access focused on day-to-day booking management:

#### Sidebar Access
- 📊 Dashboard
- 📄 Bookings
- 💵 Daily Finance (Limited)
- 📋 Activity Log
- 👥 Customers
- 👤 Profile & Password

#### Permissions
- **Dashboard:** View today's bookings, pending/confirmed counts
- **Bookings:** 
  - Create new bookings (walk-ins, phone bookings)
  - View all bookings
  - Confirm, reject, cancel bookings
  - Update booking details
  - Record payments received
  - Cannot delete bookings
- **Daily Finance:** View today's revenue summary only
  - Today's total revenue
  - Bookings count (pending, confirmed)
  - Simplified daily view (no historical analytics)
- **Activity Log:** View all system activity
- **Customers:** View customer list
- **Profile:** 
  - View own profile information
  - Change own password
- **Schedule:** Can close/reopen specific dates (no daily limit changes)

#### Restrictions
- **No access to:** Full Finance, Packages, Gallery, Settings
- **Cannot:** Delete bookings, change capacity limits, edit studio contact info

---

### 3. Staff
**Backend Role:** `staff`  
**Display Label:** `Staff`

Staff members have minimal access, restricted to their own assigned bookings:

#### Permissions
- View only bookings assigned to them
- Cannot create, edit, or delete bookings
- Cannot access any other features

---

## Backend Implementation

### Laravel Middleware
The backend uses role-based middleware in `/backend/routes/api.php`:

```php
// Receptionist and Owner access
Route::middleware('role:owner,receptionist')->group(function () {
    Route::post('bookings', [Admin\BookingController::class, 'store']);
    Route::patch('bookings/{booking}', [Admin\BookingController::class, 'update']);
    // ... other receptionist/owner routes
});

// Owner-only access
Route::middleware('role:owner')->group(function () {
    Route::delete('bookings/{booking}', [Admin\BookingController::class, 'destroy']);
    Route::put('settings', [Admin\SettingsController::class, 'update']);
    // ... other owner-only routes
});
```

### User Model
Located at `/backend/app/Models/User.php`:

```php
public const ROLE_OWNER = 'owner';
public const ROLE_RECEPTIONIST = 'receptionist';
public const ROLE_STAFF = 'staff';

public const ROLE_LABELS = [
    self::ROLE_OWNER => 'Studio Owner',
    self::ROLE_RECEPTIONIST => 'Receptionist',
    self::ROLE_STAFF => 'Staff',
];

public function isOwner(): bool
{
    return $this->role === self::ROLE_OWNER;
}

public function hasRole(string ...$roles): bool
{
    return in_array($this->role, $roles, true);
}
```

---

## Frontend Implementation

### Admin Dashboard
The main admin interface is in `/frontend/components/features/admin/AdminDashboard.tsx`.

#### Role Detection
```typescript
const { user } = useAdminAuth();
const [currentRole, setCurrentRole] = useState<'Studio Owner' | 'Receptionist'>(() => {
  if (user?.role === 'Studio Owner' || user?.role === 'Receptionist') {
    return user.role;
  }
  return 'Studio Owner';
});
```

#### Dynamic Sidebar
The sidebar filters available tabs based on role:

```typescript
const sidebarItems = [
  { id: 'Dashboard', label: t('admin.nav.dashboard'), icon: LayoutDashboard },
  { id: 'Bookings', label: t('admin.nav.bookings'), icon: FileText },
  
  // Daily Finance - Receptionist only
  ...(currentRole === 'Receptionist' ? [
    { id: 'Daily Finance' as NavTab, label: 'Daily Finance', icon: Banknote }
  ] : []),
  
  // Finance & Reports - Owner only
  ...(currentRole === 'Studio Owner' ? [
    { id: 'Finance' as NavTab, label: 'Finance & Reports', icon: Banknote }
  ] : []),
  
  // Packages, Gallery - Owner only
  ...(currentRole === 'Studio Owner' ? [
    { id: 'Packages' as NavTab, label: t('admin.nav.packages'), icon: Package },
    { id: 'Gallery' as NavTab, label: t('admin.nav.gallery'), icon: ImageIcon }
  ] : []),
  
  { id: 'Activity Log' as NavTab, label: t('admin.nav.activity'), icon: History },
  { id: 'Customers' as NavTab, label: t('admin.nav.customers'), icon: Users },
  
  // Settings - Owner only
  ...(currentRole === 'Studio Owner' ? [
    { id: 'Settings' as NavTab, label: t('admin.nav.settings'), icon: Settings }
  ] : []),
  
  // Profile - Receptionist only
  ...(currentRole === 'Receptionist' ? [
    { id: 'Profile' as NavTab, label: 'Profile & Password', icon: UserCheck }
  ] : []),
];
```

---

## Password Management

### Change Password Endpoint
**Route:** `POST /admin/profile/change-password`  
**Authentication:** Required (all roles)  
**Controller:** `/backend/app/Http/Controllers/Api/Admin/ProfileController.php`

#### Request Body
```json
{
  "current_password": "current_password_here",
  "new_password": "new_password_here",
  "new_password_confirmation": "new_password_here"
}
```

#### Response
```json
{
  "success": true,
  "data": {
    "message": "Password changed successfully."
  }
}
```

#### Error Response
```json
{
  "success": false,
  "error": {
    "code": "INVALID_PASSWORD",
    "message": "The current password is incorrect.",
    "messageKey": "errors.invalid_password"
  }
}
```

#### Validation Rules
- Current password must be correct
- New password minimum length: 6 characters
- New password must match confirmation
- Activity log entry created on successful change

#### Frontend Implementation
Located in AdminDashboard under the "Profile & Password" view:
- Form with current password, new password, and confirmation fields
- Client-side validation
- Error display
- Loading state during submission
- Success toast notification

---

## API Route Protection Summary

### Public Access (No Auth Required)
- `/api/server-date`
- `/api/public/*` (packages, services, gallery, bookings, etc.)

### Authenticated Access (All Roles)
- `POST /api/admin/logout`
- `GET /api/admin/me`
- `POST /api/admin/profile/change-password`
- `GET /api/admin/bookings` (staff see only their assignments)

### Receptionist & Owner Access
- `POST /api/admin/bookings` (create)
- `PATCH /api/admin/bookings/{id}` (update)
- `GET /api/admin/bookings/{id}/screenshot`
- `GET /api/admin/packages`
- `PATCH /api/admin/packages/{id}`
- `GET /api/admin/gallery`
- `POST /api/admin/gallery`
- `PATCH /api/admin/gallery/{id}`
- `GET /api/admin/schedule`
- `POST /api/admin/schedule/closed-dates`
- `DELETE /api/admin/schedule/closed-dates/{date}`
- `GET /api/admin/activity-log`
- `GET /api/admin/reports`
- `GET /api/admin/finance`
- `GET /api/admin/finance/payments`
- Push notification endpoints

### Owner-Only Access
- `DELETE /api/admin/bookings/{id}` (delete)
- `POST /api/admin/bookings/reset-demo`
- `POST /api/admin/packages` (create)
- `DELETE /api/admin/packages/{id}`
- `PUT /api/admin/settings` (booking policies)
- `PUT /api/admin/studio-contact` (phone numbers, payment methods)
- `PUT /api/admin/schedule/limit` (daily capacity)
- `PUT /api/admin/schedule/day-limits/{date}`
- `DELETE /api/admin/schedule/day-limits/{date}`

---

## Testing Role-Based Access

### Manual Testing Steps

1. **Test as Studio Owner:**
   - Login with owner credentials
   - Verify access to all sidebar items
   - Test Finance full reports
   - Test Settings modifications
   - Test Package/Gallery management

2. **Test as Receptionist:**
   - Login with receptionist credentials
   - Verify sidebar shows only: Dashboard, Bookings, Daily Finance, Activity Log, Customers, Profile
   - Verify Finance shows only today's summary
   - Verify no access to Settings
   - Test password change in Profile
   - Verify cannot delete bookings

3. **Test Backend Protection:**
   - Use browser dev tools or Postman
   - Login as receptionist, get token
   - Try accessing owner-only endpoints (should return 403)
   - Try modifying settings (should fail)
   - Try deleting bookings (should fail)

---

## Security Considerations

### Backend Security
✅ **Middleware protection:** All sensitive routes protected by `role:owner` or `role:owner,receptionist`  
✅ **Token validation:** Sanctum middleware validates authentication tokens  
✅ **Role verification:** User model has helper methods for role checks  
✅ **Activity logging:** All sensitive actions logged to activity log  

### Frontend Security
⚠️ **UI-only restrictions:** Frontend role checks are for UX only, not security  
⚠️ **Backend is source of truth:** Always validate permissions on the backend  
✅ **Error handling:** API errors properly handled and displayed to users  
✅ **Token management:** Secure token storage in localStorage with auto-logout on 401  

### Best Practices
1. **Never trust the frontend** for access control
2. **Always validate roles** in backend controllers
3. **Log sensitive actions** for audit trail
4. **Use middleware** for route-level protection
5. **Return 403 Forbidden** for unauthorized access, not 404
6. **Test with actual users** of each role

---

## Future Enhancements

### Planned Features
- [ ] User management interface for Studio Owner
- [ ] Create/edit/delete receptionist accounts
- [ ] Granular permissions system (custom role builder)
- [ ] Multi-staff assignment with conflict detection
- [ ] Role-based notification preferences
- [ ] Two-factor authentication (2FA)
- [ ] Session management (view/revoke active sessions)
- [ ] Permission audit log (track who changed what)

### Potential Improvements
- [ ] Rate limiting per role (stricter limits for receptionists)
- [ ] IP whitelist for owner actions
- [ ] Scheduled role switching (temporary admin access)
- [ ] Role-based data export permissions
- [ ] Mobile app with role support

---

## Troubleshooting

### "Access Denied" Errors
1. Check user's role in database: `SELECT username, role FROM users;`
2. Verify token is valid: Check Authorization header in browser dev tools
3. Check route middleware: Ensure route has correct `role:` middleware
4. Clear cache: Sometimes Laravel caches routes

### Role Not Updating in Frontend
1. Logout and login again to refresh user data
2. Check localStorage: `localStorage.getItem('hawi_admin_token')`
3. Verify `/api/admin/me` returns correct role
4. Clear browser cache

### Password Change Fails
1. Check current password is correct
2. Verify new password meets minimum length (6 characters)
3. Ensure passwords match
4. Check Laravel logs: `tail -f backend/storage/logs/laravel.log`

---

## Related Files

### Backend
- `/backend/routes/api.php` - API route definitions with middleware
- `/backend/app/Models/User.php` - User model with role constants
- `/backend/app/Http/Controllers/Api/Admin/ProfileController.php` - Password change
- `/backend/app/Http/Middleware/RoleMiddleware.php` - Role verification middleware

### Frontend
- `/frontend/components/features/admin/AdminDashboard.tsx` - Main admin interface
- `/frontend/lib/admin-auth-context.tsx` - Authentication context provider
- `/frontend/lib/api-client.ts` - API request handler with auth

### Documentation
- `/docs/ROLE_BASED_ACCESS_CONTROL.md` - This file
- `/README.md` - Project overview
