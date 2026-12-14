import React, { useState, useRef } from 'react';
import { Shield, Camera, Upload, X, CheckCircle2, AlertCircle, User } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import PasswordInput from '@/components/ui/PasswordInput';

const fieldClass =
  'w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

interface MyProfileSettingsProps {
  user: {
    name: string;
    username: string;
    role: string;
    employeeRoleLabel?: string | null;
    employeeCode?: string | null;
    phone?: string | null;
    email?: string | null;
  };
  currentRole: string;
}

/** My Profile component with photo upload and password change */
export default function MyProfileSettings({ user, currentRole }: MyProfileSettingsProps) {
  // Profile Photo State
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Password Change State
  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'U';

  // Handle Photo Upload
  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setPhotoError('Please select an image file (JPG, PNG, GIF)');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Image size must be less than 5MB');
      return;
    }

    setPhotoError('');
    setUploadingPhoto(true);

    // Read and preview the image
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      setProfilePhoto(dataUrl);
      setUploadingPhoto(false);
      // TODO: Upload to server
      // await apiRequest('/api/admin/profile/photo', { method: 'POST', body: { photo: dataUrl } });
    };
    reader.onerror = () => {
      setPhotoError('Failed to read image file');
      setUploadingPhoto(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    setProfilePhoto(null);
    setPhotoError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    // TODO: Remove from server
    // await apiRequest('/api/admin/profile/photo', { method: 'DELETE' });
  };

  // Handle Password Change
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!passwordForm.current || !passwordForm.next || !passwordForm.confirm) {
      return setPasswordError('All fields are required.');
    }
    if (passwordForm.next.length < 6) {
      return setPasswordError('New password must be at least 6 characters.');
    }
    if (passwordForm.next !== passwordForm.confirm) {
      return setPasswordError('New passwords do not match.');
    }

    setSavingPassword(true);
    try {
      await apiRequest('/api/admin/profile/change-password', {
        method: 'POST',
        body: {
          current_password: passwordForm.current,
          new_password: passwordForm.next,
          new_password_confirmation: passwordForm.confirm
        }
      });
      setPasswordForm({ current: '', next: '', confirm: '' });
      setPasswordSuccess('Password changed successfully. Use your new password at next sign-in.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not change the password. Please verify your current password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Information Card */}
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-6">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--gold)]" />
            <span>Profile Information</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Your account details and profile photo
          </p>
        </div>

        {/* Profile Photo Section */}
        <div className="flex flex-col sm:flex-row items-start gap-6">
          <div className="relative">
            {profilePhoto ? (
              <img
                src={profilePhoto}
                alt="Profile"
                className="w-24 h-24 rounded-full object-cover border-4 border-[var(--gold)]"
              />
            ) : (
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center text-white font-bold text-3xl border-4 border-[var(--surface)]">
                {initials}
              </div>
            )}

            {profilePhoto && (
              <button
                type="button"
                onClick={handleRemovePhoto}
                className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 transition-colors shadow-md"
                title="Remove photo"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex-1 space-y-3">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoSelect}
                className="hidden"
                id="profile-photo-input"
              />
              <label
                htmlFor="profile-photo-input"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--card-subtle)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--gold)]/50 transition-colors cursor-pointer"
              >
                {uploadingPhoto ? (
                  <>
                    <Upload className="w-4 h-4 animate-pulse" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>{profilePhoto ? 'Change Photo' : 'Upload Photo'}</span>
                  </>
                )}
              </label>
            </div>

            <p className="text-[11px] text-[var(--text-muted)]">
              JPG, PNG or GIF. Max size 5MB. Recommended: 400x400px square image.
            </p>

            {photoError && (
              <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{photoError}</span>
              </div>
            )}
          </div>
        </div>

        {/* User Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--border)]">
          <div>
            <label className="text-xs font-semibold text-[var(--text-muted)]">Full Name</label>
            <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)]">
              {user.name}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-muted)]">Username</label>
            <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)] font-mono">
              {user.username}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-muted)]">Role</label>
            <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)]">
              {user.employeeRoleLabel ? `${currentRole} · ${user.employeeRoleLabel}` : currentRole}
            </div>
          </div>

          {user.employeeCode && (
            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)]">Employee ID</label>
              <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)] font-mono">
                {user.employeeCode}
              </div>
            </div>
          )}

          {user.phone && (
            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)]">Phone</label>
              <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)]">
                {user.phone}
              </div>
            </div>
          )}

          {user.email && (
            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)]">Email</label>
              <div className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--text)]">
                {user.email}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Change Password Card */}
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--gold)]" />
            <span>Change Password</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Update your sign-in password. You'll need your current password to confirm the change.
          </p>
        </div>

        <form className="space-y-4" onSubmit={handlePasswordSubmit}>
          {passwordError && (
            <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordSuccess && (
            <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="current-password">
              Current Password
            </label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              value={passwordForm.current}
              onChange={(v) => setPasswordForm({ ...passwordForm, current: v })}
              className={fieldClass}
              placeholder="Enter current password"
              disabled={savingPassword}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="new-password">
              New Password
            </label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              value={passwordForm.next}
              onChange={(v) => setPasswordForm({ ...passwordForm, next: v })}
              className={fieldClass}
              placeholder="Enter new password (min. 6 characters)"
              disabled={savingPassword}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="confirm-password">
              Confirm New Password
            </label>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              value={passwordForm.confirm}
              onChange={(v) => setPasswordForm({ ...passwordForm, confirm: v })}
              className={fieldClass}
              placeholder="Confirm new password"
              disabled={savingPassword}
            />
          </div>

          <button
            type="submit"
            disabled={savingPassword || !passwordForm.current || !passwordForm.next || !passwordForm.confirm}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <Shield className="w-3.5 h-3.5" />
            {savingPassword ? 'Updating Password…' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
