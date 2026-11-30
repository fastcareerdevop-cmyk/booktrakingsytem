import { FormEvent, useState } from 'react';
import { Button } from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

export function PasswordUpdatePage() {
  const { success, error } = useToast();
  const [usePin, setUsePin] = useState(false);
  const [credential, setCredential] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmation) {
      error('The new passwords do not match.');
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      error('The new password is too long.');
      return;
    }

    setSaving(true);
    try {
      await api.post('/auth/admin/password', usePin
        ? { method: 'PIN', pin: credential, newPassword }
        : { method: 'PASSWORD', currentPassword: credential, newPassword });
      setCredential('');
      setNewPassword('');
      setConfirmation('');
      setUsePin(false);
      success('Admin password updated.');
    } catch (err: any) {
      error(err.response?.data?.message || 'Could not update the password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-lg space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">Password Update</h1>
      <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <fieldset disabled={saving} className="space-y-4">
          <label className="block text-sm font-medium">
            {usePin ? 'Admin Security PIN' : 'Current password'}
            <input key={String(usePin)} className={inputClass} type="password" required
              autoComplete={usePin ? 'off' : 'current-password'}
              inputMode={usePin ? 'numeric' : undefined}
              pattern={usePin ? '[0-9]{4}' : undefined}
              maxLength={usePin ? 4 : undefined}
              value={credential} onChange={(event) => setCredential(event.target.value)} />
          </label>
          <button type="button" className="text-sm font-medium text-indigo-700 underline" onClick={() => {
            setCredential('');
            setUsePin(!usePin);
          }}>
            {usePin ? 'Use current password' : 'Forgot current password? Use Admin PIN'}
          </button>
          <label className="block text-sm font-medium">
            New password
            <input className={inputClass} type="password" autoComplete="new-password" required minLength={8}
              value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
            <span className="text-xs text-slate-500">At least 8 characters.</span>
          </label>
          <label className="block text-sm font-medium">
            Confirm new password
            <input className={inputClass} type="password" autoComplete="new-password" required minLength={8}
              value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </label>
          <Button type="submit" isLoading={saving}>Update Password</Button>
        </fieldset>
      </form>
    </section>
  );
}
