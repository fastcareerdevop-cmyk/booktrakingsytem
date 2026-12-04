import { useState, type FormEvent } from 'react';
import api from '../../services/api';
import { Button } from './Button';
import { Modal } from './Modal';
import { useToast } from '../../context/ToastContext';

export function EmployeePasswordReset({ loginEmail }: { loginEmail: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showCodeForm, setShowCodeForm] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const toast = useToast();
  const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

  function close() {
    setOpen(false);
    setShowCodeForm(false);
    setCode('');
    setPassword('');
    setConfirmation('');
    setNotice('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    if (showCodeForm && password !== confirmation) {
      toast.error('Passwords do not match.');
      return;
    }

    setSending(true);
    try {
      if (!showCodeForm) {
        const { data } = await api.post('/auth/employee/forgot-password', { email });
        setNotice(data.message);
        setShowCodeForm(true);
      } else {
        const { data } = await api.post('/auth/employee/reset-password', { email, code, newPassword: password });
        toast.success(data.message);
        close();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Password reset failed. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button type="button" className="text-sm font-semibold text-red-700 hover:underline" onClick={() => { setEmail(loginEmail); setOpen(true); }}>
        Forgot password?
      </button>
      <Modal isOpen={open} onClose={() => { if (!sending) close(); }} title="Reset employee password">
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm font-medium">
            Employee email
            <input className={inputClass} type="email" value={email} required autoComplete="email" readOnly={showCodeForm}
              onChange={event => setEmail(event.target.value)} />
          </label>
          {showCodeForm && (
            <>
              {notice && <p role="status" className="text-sm text-slate-600">{notice}</p>}
              <label className="block text-sm font-medium">
                Reset code from email
                <input className={inputClass} value={code} required autoComplete="one-time-code" onChange={event => setCode(event.target.value)} />
              </label>
              <label className="block text-sm font-medium">
                New password
                <input className={inputClass} type="password" value={password} required minLength={8} autoComplete="new-password"
                  onChange={event => setPassword(event.target.value)} />
              </label>
              <label className="block text-sm font-medium">
                Confirm new password
                <input className={inputClass} type="password" value={confirmation} required minLength={8} autoComplete="new-password"
                  onChange={event => setConfirmation(event.target.value)} />
              </label>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {showCodeForm && <Button type="button" variant="outline" disabled={sending} onClick={() => setShowCodeForm(false)}>Request another code</Button>}
            <Button type="submit" isLoading={sending}>{showCodeForm ? 'Reset password' : 'Send reset code'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
