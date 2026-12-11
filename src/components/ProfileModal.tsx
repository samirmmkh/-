import React, { useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, KeyRound, Lock, Phone, Trash2, User, X } from 'lucide-react';
import { useAppStore } from '@/src/context/AppStoreContext';
import { normalizeDigits } from '@/src/lib/authCrypto';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
}

function resizeImageToDataUrl(file: File, size = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ open, onClose }) => {
  const { authSession, riderAccounts, orders, updateUserProfile } = useAppStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const phone = authSession?.riderPhone || '';
  const normalizedPhone = normalizeDigits(phone);

  const currentRider = useMemo(
    () => riderAccounts.find((r) => normalizeDigits(r.phone) === normalizedPhone),
    [riderAccounts, normalizedPhone]
  );

  const avatarUrl = authSession?.avatarData || currentRider?.avatarData;
  const displayName = authSession?.riderName || currentRider?.name || 'مستخدم مشواري';

  const stats = useMemo(() => {
    const myOrders = orders.filter((o) => {
      const matchesRider =
        normalizedPhone && normalizeDigits(o.customerPhone || '') === normalizedPhone;
      const matchesDriver = authSession?.driverId && o.driverId === authSession.driverId;
      return matchesRider || matchesDriver;
    });
    const completed = myOrders.filter((o) => o.status === 'completed').length;
    return { total: myOrders.length, completed };
  }, [orders, normalizedPhone, authSession?.driverId]);

  if (!open || !authSession) return null;

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingAvatar(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 192);
      const res = await updateUserProfile({ avatarData: dataUrl });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر حفظ الصورة.');
      } else {
        setSuccessMsg('تم تحديث الصورة الشخصية بنجاح.');
      }
    } catch {
      setErrorMsg('تعذر قراءة ملف الصورة المختار.');
    } finally {
      setSavingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteAvatar = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingAvatar(true);
    try {
      const res = await updateUserProfile({ avatarData: null });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر حذف الصورة.');
      } else {
        setSuccessMsg('تم حذف الصورة الشخصية.');
      }
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('كلمة السر الجديدة يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('تأكيد كلمة السر غير متطابق.');
      return;
    }

    setSavingPass(true);
    try {
      const res = await updateUserProfile({
        currentPassword,
        newPassword,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر تغيير كلمة السر.');
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setSuccessMsg('تم تغيير كلمة السر وحفظها بنجاح.');
      }
    } finally {
      setSavingPass(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="حسابي"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="font-display text-lg font-extrabold text-slate-900">حسابي</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Large Circular Avatar + Change/Delete Controls */}
        <div className="flex flex-col items-center gap-3">
          <div className="relative h-24 w-24 overflow-hidden rounded-full border-2 border-emerald-700/20 bg-slate-100 flex items-center justify-center shadow-xs">
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className="h-full w-full object-cover" />
            ) : (
              <User className="h-10 w-10 text-slate-400" />
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={savingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{savingAvatar ? 'جاري الحفظ...' : 'تغيير الصورة'}</span>
            </button>

            {avatarUrl && (
              <button
                type="button"
                disabled={savingAvatar}
                onClick={handleDeleteAvatar}
                className="flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف الصورة</span>
              </button>
            )}
          </div>
        </div>

        {/* Read-only Name & Phone */}
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
              <User className="h-3.5 w-3.5" />
              <span>الاسم (للقراءة فقط)</span>
            </div>
            <div className="flex min-h-[40px] items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800">
              <span>{displayName}</span>
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
              <Phone className="h-3.5 w-3.5" />
              <span>رقم الموبايل (للقراءة فقط)</span>
            </div>
            <div className="flex min-h-[40px] items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 tabular-nums">
              <span dir="ltr">{phone}</span>
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            </div>
          </div>
        </div>

        {/* Simple Trip Stats */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
            <div className="text-[11px] font-semibold text-slate-500">إجمالي الرحلات</div>
            <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-center">
            <div className="text-[11px] font-semibold text-emerald-800">الرحلات المكتملة</div>
            <div className="mt-0.5 text-lg font-extrabold text-emerald-700 tabular-nums">
              {stats.completed}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Change Password Form */}
        <form onSubmit={handleChangePassword} className="space-y-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
            <KeyRound className="h-4 w-4 text-emerald-700" />
            <span>تغيير كلمة السر</span>
          </div>

          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="كلمة السر الحالية"
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="كلمة السر الجديدة (6 أحرف على الأقل)"
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="تأكيد كلمة السر الجديدة"
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold focus:border-emerald-700 focus:bg-white focus:outline-none"
          />

          <button
            type="submit"
            disabled={savingPass}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-bold text-white transition hover:bg-slate-800 disabled:bg-slate-300"
          >
            {savingPass ? 'جاري التحديث...' : 'حفظ كلمة السر الجديدة'}
          </button>
        </form>
      </div>
    </div>
  );
};
