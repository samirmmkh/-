import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Lock,
  LogOut,
  MapPin,
  ShieldCheck,
  User,
} from 'lucide-react';
import { AdminDashboard } from '@/src/components/AdminDashboard';
import { CustomerView } from '@/src/components/CustomerView';
import { DriverView } from '@/src/components/DriverView';
import { ExternalMapLinks } from '@/src/components/ExternalMapLinks';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { ProfileModal } from '@/src/components/ProfileModal';
import { PWAInstallButton } from '@/src/components/PWAInstallButton';
import { RoleAuthGate } from '@/src/components/RoleAuthGate';
import {
  VillageMap,
  type MapPickTarget,
  type TrackedDriverDisplay,
  type TrackedRiderDisplay,
} from '@/src/components/VillageMap';
import { ApiConfigProvider } from '@/src/context/ApiConfigContext';
import { AppStoreProvider, useAppStore } from '@/src/context/AppStoreContext';
import { normalizeDigits } from '@/src/lib/authCrypto';
import { MAP_CENTER } from '@/src/lib/constants';
import type { Coordinates, Landmark, Order } from '@/src/types/app';

function detectAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname.endsWith('/admin') ||
    window.location.hash === '#/admin'
  );
}

interface WorkspaceProps {
  onOpenAdminRoute: () => void;
}

function MeshwryWorkspace({ onOpenAdminRoute }: WorkspaceProps) {
  const {
    authSession,
    riderAccounts,
    drivers,
    landmarks,
    settings,
    orders,
    isBooting,
    appToast,
    switchActiveMode,
    logoutSession,
  } = useAppStore();

  const [profileOpen, setProfileOpen] = useState(false);
  const [pickup, setPickup] = useState<Coordinates | null>(() => ({
    lat: MAP_CENTER.lat,
    lng: MAP_CENTER.lng,
    label: 'المركز الرئيسي للقرية',
    landmarkId: 'lm-center',
    zone_id: 'village_center',
  }));
  const [dropoff, setDropoff] = useState<Coordinates | null>(null);
  const [pickTarget, setPickTarget] = useState<MapPickTarget>('dropoff');
  const [focusDriverTrigger, setFocusDriverTrigger] = useState(0);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);

  if (isBooting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-700">
        <div className="flex flex-col items-center gap-3">
          <img src="/icon.svg" alt="مشواري" className="h-14 w-14 rounded-2xl shadow-xs" />
          <span className="text-sm font-bold text-slate-600">جاري التحميل...</span>
        </div>
      </div>
    );
  }

  if (!authSession) {
    return <RoleAuthGate onOpenAdminRoute={onOpenAdminRoute} />;
  }

  const activeMode: 'customer' | 'driver' =
    authSession.role === 'driver' ? 'driver' : 'customer';

  const normalizedPhone = authSession.riderPhone
    ? normalizeDigits(authSession.riderPhone)
    : '';

  const currentDriver = authSession.driverId
    ? drivers.find((d) => d.id === authSession.driverId)
    : normalizedPhone
    ? drivers.find((d) => normalizeDigits(d.phone) === normalizedPhone)
    : undefined;

  const currentRider = normalizedPhone
    ? riderAccounts.find((r) => normalizeDigits(r.phone) === normalizedPhone)
    : undefined;

  const userAvatar = authSession.avatarData || currentRider?.avatarData;

  const isDriverApproved = Boolean(
    currentDriver &&
      currentDriver.isActive &&
      currentDriver.verificationStatus !== 'pending' &&
      currentDriver.verificationStatus !== 'suspended' &&
      currentDriver.verificationStatus !== 'banned'
  );

  const canViewMap =
    activeMode === 'driver'
      ? Boolean(isDriverApproved && currentDriver?.mapAllowed === true)
      : Boolean(
          currentRider
            ? currentRider.isActive && !currentRider.isBanned && currentRider.mapAllowed
            : true
        );

  const focusedOrder: Order | undefined =
    activeMode === 'customer'
      ? orders.find(
          (o) =>
            (o.status === 'accepted' ||
              o.status === 'arrived' ||
              o.status === 'in_progress') &&
            (!normalizedPhone ||
              !o.customerPhone ||
              normalizeDigits(o.customerPhone) === normalizedPhone)
        )
      : currentDriver
      ? orders.find(
          (o) =>
            o.driverId === currentDriver.id &&
            (o.status === 'accepted' ||
              o.status === 'arrived' ||
              o.status === 'in_progress')
        )
      : undefined;

  const handleMapClick = (coords: Coordinates, matchedLandmark?: Landmark) => {
    if (!canViewMap || focusedOrder || activeMode !== 'customer') return;

    const resolved: Coordinates = matchedLandmark
      ? {
          lat: matchedLandmark.lat,
          lng: matchedLandmark.lng,
          label: matchedLandmark.name,
          landmarkId: matchedLandmark.id,
          zone_id: matchedLandmark.zone_id,
        }
      : coords;

    if (pickTarget === 'pickup') {
      setPickup(resolved);
      setPickTarget(dropoff ? null : 'dropoff');
    } else {
      setDropoff(resolved);
      setPickTarget(null);
    }
  };

  const handleToggleCustomerPick = (target: 'pickup' | 'dropoff') => {
    if (!canViewMap || focusedOrder) return;
    setPickTarget((prev) => (prev === target ? null : target));
  };

  let trackedDriverLocation: TrackedDriverDisplay | null = null;
  let trackedRiderLocation: TrackedRiderDisplay | null = null;

  if (focusedOrder) {
    const assignedDriver = focusedOrder.driverId
      ? drivers.find((d) => d.id === focusedOrder.driverId)
      : undefined;
    const driverCoords =
      (activeMode === 'driver' ? currentDriver?.liveLocation : undefined) ??
      focusedOrder.driverLiveLocation ??
      assignedDriver?.liveLocation ?? {
        lat: MAP_CENTER.lat,
        lng: MAP_CENTER.lng,
        updatedAt: focusedOrder.createdAt,
      };

    trackedDriverLocation = {
      lat: driverCoords.lat,
      lng: driverCoords.lng,
      driverName: focusedOrder.driverName || assignedDriver?.name || 'الكابتن',
      updatedAt: driverCoords.updatedAt,
      targetCoord:
        focusedOrder.status === 'accepted' || focusedOrder.status === 'arrived'
          ? focusedOrder.pickup
          : focusedOrder.dropoff,
    };

    trackedRiderLocation = {
      lat: focusedOrder.riderLiveLocation?.lat ?? focusedOrder.pickup.lat,
      lng: focusedOrder.riderLiveLocation?.lng ?? focusedOrder.pickup.lng,
      riderName: focusedOrder.customerName || 'الراكب',
      updatedAt: focusedOrder.riderLiveLocation?.updatedAt ?? focusedOrder.createdAt,
    };
  } else if (activeMode === 'driver' && currentDriver?.liveLocation) {
    trackedDriverLocation = {
      lat: currentDriver.liveLocation.lat,
      lng: currentDriver.liveLocation.lng,
      driverName: currentDriver.name,
      updatedAt: currentDriver.liveLocation.updatedAt,
    };
  }

  const mapPickup = focusedOrder ? focusedOrder.pickup : pickup;
  const mapDropoff = focusedOrder ? focusedOrder.dropoff : dropoff;
  const effectivePickTarget: MapPickTarget =
    !canViewMap || focusedOrder || activeMode === 'driver' ? null : pickTarget;

  const handleTrackDriver = (order: Order) => {
    setPickup(order.pickup);
    setDropoff(order.dropoff);
    setPickTarget(null);
    setFocusDriverTrigger((n) => n + 1);
    mapWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Global Top-Center Toast Notification */}
      {appToast && (
        <div
          className="pointer-events-none fixed top-16 right-0 left-0 z-[1100] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold shadow-lg ${
              appToast.type === 'err'
                ? 'border-red-200 bg-red-600 text-white'
                : 'border-emerald-700 bg-slate-900 text-white'
            }`}
          >
            {appToast.type === 'err' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{appToast.text}</span>
          </div>
        </div>
      )}

      {/* Sticky Translucent White Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-[58px] max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-6">
          {/* Right (RTL Start): App Name */}
          <div className="flex items-center gap-2 shrink-0">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl shadow-xs" />
            <span className="font-display text-lg font-extrabold tracking-tight text-emerald-700 whitespace-nowrap">
              مشواري
            </span>
          </div>

          {/* Center: Mode Switcher Capsule (الراكب / الكابتن) */}
          <div
            className="grid grid-cols-2 gap-1 rounded-full bg-slate-100 p-1 shrink-0"
            role="tablist"
            aria-label="تبديل الوضع"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'customer'}
              onClick={() => switchActiveMode('customer')}
              className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
                activeMode === 'customer'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>الراكب</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'driver'}
              onClick={() => switchActiveMode('driver')}
              className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
                activeMode === 'driver'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              <span>الكابتن</span>
            </button>
          </div>

          {/* Left (RTL End): تثبيت التطبيق + حسابي + الإدارة + خروج */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!focusedOrder && <PWAInstallButton />}

            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
              title="حسابي"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {userAvatar ? (
                  <img src={userAvatar} alt="صورتي" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="hidden sm:inline">حسابي</span>
            </button>

            {!focusedOrder && (
              <button
                type="button"
                onClick={onOpenAdminRoute}
                className="flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                title="الإدارة"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-slate-700" />
                <span className="hidden md:inline">الإدارة</span>
              </button>
            )}

            <button
              type="button"
              onClick={logoutSession}
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 whitespace-nowrap"
              title="خروج"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="mx-auto max-w-7xl px-3 py-4 pb-10 sm:px-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Interactive Map: >50% screen height on mobile, wider & sticky on desktop */}
          <div
            ref={mapWrapperRef}
            className="order-1 lg:order-2 lg:col-span-7 lg:sticky lg:top-20"
          >
            {canViewMap ? (
              <>
                <VillageMap
                  landmarks={landmarks}
                  pickup={mapPickup}
                  dropoff={mapDropoff}
                  villageRadiusKm={settings.villageRadiusKm}
                  pickTarget={effectivePickTarget}
                  onMapClick={handleMapClick}
                  onDragPickup={activeMode === 'customer' && !focusedOrder ? setPickup : undefined}
                  onDragDropoff={activeMode === 'customer' && !focusedOrder ? setDropoff : undefined}
                  trackedDriverLocation={trackedDriverLocation}
                  trackedRiderLocation={trackedRiderLocation}
                  focusDriverTrigger={focusDriverTrigger}
                  className="h-[56vh] min-h-[340px] sm:h-[430px] lg:h-[calc(100vh-11rem)]"
                />
                {!focusedOrder && (
                  <>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-700" />
                        <span>نطاق القرية والقرى المجاورة · المسارات تتبع الطرق الفعلية</span>
                      </div>
                      <div className="tabular-nums font-semibold">
                        {landmarks.length} معلم · حدود القرية {settings.villageRadiusKm} كم
                      </div>
                    </div>
                    {(mapPickup || mapDropoff) && (
                      <div className="mt-2.5">
                        <ExternalMapLinks pickup={mapPickup} dropoff={mapDropoff} />
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <div className="flex h-[280px] flex-col items-center justify-center rounded-2xl border border-amber-200 bg-amber-50/70 p-6 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
                  <Lock className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {activeMode === 'driver'
                    ? 'الخريطة متاحة بعد اعتماد حساب الكابتن'
                    : 'عرض الخرائط غير متاح لهذا الحساب حالياً'}
                </h3>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-600">
                  {activeMode === 'driver'
                    ? 'ستظهر الخريطة التفاعلية ومسار العميل فور مراجعة وتفعيل حسابك من قِبل الإدارة.'
                    : 'يرجى التواصل مع إدارة التطبيق لتفعيل الحساب والسماح بعرض الخرائط.'}
                </p>
              </div>
            )}
          </div>

          {/* Active Role Cards Column */}
          <div className="order-2 lg:order-1 lg:col-span-5">
            {activeMode === 'customer' ? (
              <CustomerView
                pickup={pickup}
                dropoff={dropoff}
                pickTarget={pickTarget}
                onSetPickup={setPickup}
                onSetDropoff={setDropoff}
                onTogglePickTarget={handleToggleCustomerPick}
                onTrackDriver={handleTrackDriver}
                canUseMap={canViewMap}
              />
            ) : (
              <DriverView canUseMap={canViewMap} />
            )}
          </div>
        </div>
      </main>

      {!focusedOrder && <OfflineIndicator />}
      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}

function AppRouter() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(detectAdminRoute);

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(detectAdminRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateTo = useCallback((path: '/' | '/admin') => {
    try {
      window.history.pushState({}, '', path);
    } catch {
      window.location.hash = path === '/admin' ? '#/admin' : '#/';
    }
    setIsAdminRoute(path === '/admin');
  }, []);

  if (isAdminRoute) {
    return <AdminDashboard onBackToApp={() => navigateTo('/')} />;
  }

  return <MeshwryWorkspace onOpenAdminRoute={() => navigateTo('/admin')} />;
}

export default function App() {
  return (
    <ApiConfigProvider>
      <AppStoreProvider>
        <AppRouter />
      </AppStoreProvider>
    </ApiConfigProvider>
  );
}
