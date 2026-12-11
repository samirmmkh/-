import React, { useState } from 'react';
import { Lock, Phone, ShieldCheck, User } from 'lucide-react';
import { useAppStore } from '@/src/context/AppStoreContext';

interface RoleAuthGateProps {
  onOpenAdminRoute: () => void;
}

export const RoleAuthGate: React.FC<RoleAuthGateProps> = ({ onOpenAdminRoute }) => {
  const { loginWithPassword, registerUserAccount } = useAppStore();

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(
    () => localStorage.getItem('tawsila_customer_phone') || ''
  );
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsBusy(true);
    try {
      const res =
        tab === 'register'
          ? await registerUserAccount({ name, phone, password })
          : await loginWithPassword({ phone, password });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر تسجيل الدخول، يرجى مراجعة البيانات.');
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-center px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        {/* App Icon + Large Title */}
        <div className="mb-6 text-center">
          <img
            src="/icon.svg"
            alt="أيقونة مشواري ابوغنيمه"
            className="mx-auto mb-3.5 h-16 w-16 rounded-2xl shadow-sm"
          />
          <h1 className="font-display text-3xl font-extrabold text-slate-900">
            مشواري ابوغنيمه
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            توصيل ومشاوير القرية والقرى المجاورة بسهولة وأمان
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 space-y-5">
          {/* Two Tabs: دخول / حساب جديد */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] rounded-xl text-sm font-bold transition ${
                tab === 'login'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              دخول
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => {
                setTab('register');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] rounded-xl text-sm font-bold transition ${
                tab === 'register'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              حساب جديد
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'register' && (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <User className="h-3.5 w-3.5 text-emerald-700" />
                  <span>الاسم</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="أحمد محمد"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Phone className="h-3.5 w-3.5 text-emerald-700" />
                <span>رقم الموبايل</span>
              </label>
              <input
                type="tel"
                required
                inputMode="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01012345678"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-right text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Lock className="h-3.5 w-3.5 text-emerald-700" />
                <span>كلمة السر</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6 أحرف على الأقل"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800 active:scale-[0.99] disabled:bg-slate-300"
            >
              {isBusy
                ? 'جاري التنفيذ...'
                : tab === 'register'
                ? 'إنشاء حساب جديد'
                : 'دخول'}
            </button>
          </form>
        </div>

        {/* Small Admin Dashboard Link Underneath */}
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onOpenAdminRoute}
            className="inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold text-slate-500 transition hover:text-emerald-700"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>لوحة الإدارة</span>
          </button>
        </div>
      </div>
    </div>
  );
};
