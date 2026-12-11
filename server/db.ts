import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DRIVERS, DEFAULT_LANDMARKS, DEFAULT_PRICING_SETTINGS } from "../src/lib/constants.ts";
import type {
  AdminAccount,
  Coordinates,
  Driver,
  DriverOffer,
  DriverVerificationStatus,
  Landmark,
  LandmarkCategory,
  Order,
  OrderStatus,
  PricingSettings,
  RiderAccount,
  ServiceType,
  VehicleType,
  WalletTransaction,
  ZoneId,
} from "../src/types/app.ts";

export interface EarningsTotals {
  tripsCount: number;
  grossFare: number;
  commission: number;
  netEarnings: number;
}

export interface EarningsBucket extends EarningsTotals {
  key: string;
  label: string;
  sublabel: string;
}

export interface DriverEarningsSummary {
  today: EarningsTotals;
  thisWeek: EarningsTotals;
  allTime: EarningsTotals;
  daily: EarningsBucket[];
  weekly: EarningsBucket[];
}

export const MAP_CENTER = { lat: 31.27814, lng: 30.63744 };

export function resolveDbPath(): string {
  const configured = process.env.VILLAGE_DB_PATH?.trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "village.db");
}

const DB_PATH = resolveDbPath();
export const db = new DatabaseSync(DB_PATH);

function toPlain<T>(row: unknown): T {
  return Object.assign({}, row) as T;
}

function toPlainList<T>(rows: unknown[]): T[] {
  return rows.map((r) => Object.assign({}, r) as T);
}

export function normalizeDigits(input: string): string {
  const arabicDigits: Record<string, string> = {
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
  };
  return String(input || "")
    .trim()
    .replace(/[٠-٩]/g, (ch) => arabicDigits[ch] ?? ch)
    .replace(/\s+/g, "");
}

export function normalizePhone(phone: string): string {
  const digits = normalizeDigits(phone).replace(/[^\d+]/g, "");
  if (digits.startsWith("+20")) return "0" + digits.slice(3);
  if (digits.startsWith("20") && digits.length >= 12) return "0" + digits.slice(2);
  return digits;
}

export function hashPasswordServer(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordServer(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  if (storedHash.includes(":")) {
    const [salt, expectedHex] = storedHash.split(":");
    const digest = crypto.createHash("sha256").update(`${salt}:${password}`).digest("hex");
    return digest === expectedHex;
  }
  return false;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function createSchemaTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS landmarks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      zone_id TEXT NOT NULL DEFAULT 'village_center',
      category TEXT NOT NULL DEFAULT 'hub',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      is_partner INTEGER NOT NULL DEFAULT 0,
      keywords TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT,
      password_hash TEXT,
      phone TEXT NOT NULL,
      national_id TEXT,
      document_name TEXT,
      document_preview TEXT,
      vehicle_type TEXT NOT NULL DEFAULT 'tuktuk',
      plate_number TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'pending',
      is_active INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 0,
      map_allowed INTEGER NOT NULL DEFAULT 0,
      wallet_balance REAL NOT NULL DEFAULT 0,
      lat REAL,
      lng REAL,
      location_updated_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rider_accounts (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      avatar_data TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_banned INTEGER NOT NULL DEFAULT 0,
      map_allowed INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      national_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_owner INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      map_allowed INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rides_orders (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      service_type TEXT NOT NULL DEFAULT 'ride',
      vehicle_type TEXT NOT NULL DEFAULT 'tuktuk',
      pickup_json TEXT NOT NULL,
      dropoff_json TEXT NOT NULL,
      extra_stops INTEGER NOT NULL DEFAULT 0,
      delivery_notes TEXT,
      cash_order_amount REAL,
      distance_km REAL NOT NULL DEFAULT 0,
      estimated_trip_minutes INTEGER,
      is_outside_village INTEGER NOT NULL DEFAULT 0,
      night_surcharge_applied INTEGER NOT NULL DEFAULT 0,
      raw_price REAL NOT NULL DEFAULT 0,
      suggested_price REAL NOT NULL DEFAULT 0,
      rider_offer_price REAL NOT NULL DEFAULT 0,
      final_price REAL NOT NULL DEFAULT 0,
      commission_amount REAL NOT NULL DEFAULT 0,
      driver_net_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      customer_name TEXT NOT NULL DEFAULT '',
      customer_phone TEXT NOT NULL DEFAULT '',
      driver_id TEXT,
      driver_name TEXT,
      driver_lat REAL,
      driver_lng REAL,
      driver_loc_updated_at INTEGER,
      rider_lat REAL,
      rider_lng REAL,
      rider_loc_updated_at INTEGER,
      arrived_at INTEGER,
      started_at INTEGER,
      completed_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS ride_offers (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      driver_id TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      offered_price REAL NOT NULL,
      eta_minutes INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      FOREIGN KEY(order_id) REFERENCES rides_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      driver_id TEXT NOT NULL,
      amount REAL NOT NULL,
      type TEXT NOT NULL,
      note TEXT NOT NULL,
      order_id TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export function initDb(): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  // Upgrade schema seamlessly if legacy Turn 1 draft tables exist with empty user data
  const hasRiderAccounts = Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rider_accounts'").get(),
  );
  if (!hasRiderAccounts) {
    const legacyTables = [
      "sessions",
      "wallet_transactions",
      "ride_offers",
      "rides_orders",
      "drivers",
      "landmarks",
      "app_settings",
      "accounts",
    ];
    let hasLegacyData = false;
    try {
      const accRow = db.prepare("SELECT COUNT(*) AS cnt FROM accounts").get() as { cnt: number } | undefined;
      const ordRow = db.prepare("SELECT COUNT(*) AS cnt FROM rides_orders").get() as { cnt: number } | undefined;
      if ((accRow?.cnt ?? 0) > 0 || (ordRow?.cnt ?? 0) > 0) {
        hasLegacyData = true;
      }
    } catch {
      // ignore if table absent
    }
    if (!hasLegacyData) {
      db.exec("PRAGMA foreign_keys = OFF;");
      for (const tbl of legacyTables) {
        db.exec(`DROP TABLE IF EXISTS ${tbl};`);
      }
      db.exec("PRAGMA foreign_keys = ON;");
    }
  }

  createSchemaTables();

  // Safe incremental column migrations for existing village.db databases
  const safeMigrations = [
    "ALTER TABLE rider_accounts ADD COLUMN password_hash TEXT",
    "ALTER TABLE rider_accounts ADD COLUMN avatar_data TEXT",
  ];
  for (const sql of safeMigrations) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  // Seed default landmarks if empty
  const lmCount = (db.prepare("SELECT COUNT(*) AS cnt FROM landmarks").get() as { cnt: number }).cnt;
  if (lmCount === 0) {
    const insertLm = db.prepare(`
      INSERT INTO landmarks (id, name, zone_id, category, lat, lng, is_partner, keywords)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const lm of DEFAULT_LANDMARKS) {
      insertLm.run(
        lm.id,
        lm.name,
        lm.zone_id,
        lm.category,
        lm.lat,
        lm.lng,
        lm.is_partner ? 1 : 0,
        JSON.stringify(lm.keywords ?? []),
      );
    }
  }

  // Seed default drivers if empty
  const drvCount = (db.prepare("SELECT COUNT(*) AS cnt FROM drivers").get() as { cnt: number }).cnt;
  if (drvCount === 0) {
    const insertDrv = db.prepare(`
      INSERT INTO drivers (
        id, name, phone, vehicle_type, plate_number, verification_status,
        is_active, is_available, map_allowed, wallet_balance, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = Date.now();
    for (const drv of DEFAULT_DRIVERS) {
      insertDrv.run(
        drv.id,
        drv.name,
        drv.phone,
        drv.vehicleType,
        drv.plateNumber,
        drv.verificationStatus ?? "approved",
        drv.isActive ? 1 : 0,
        drv.isAvailable ? 1 : 0,
        drv.mapAllowed !== false ? 1 : 0,
        drv.walletBalance,
        now,
      );
    }
  }

  // Seed default pricing settings if missing
  const settingsRow = db
    .prepare("SELECT value FROM app_settings WHERE key = 'pricing_settings'")
    .get() as { value: string } | undefined;
  if (!settingsRow) {
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('pricing_settings', ?)").run(
      JSON.stringify(DEFAULT_PRICING_SETTINGS),
    );
  }
}

export function getPricingSettings(): PricingSettings {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'pricing_settings'")
    .get() as { value: string } | undefined;
  if (!row) return DEFAULT_PRICING_SETTINGS;
  try {
    const parsed = JSON.parse(row.value) as Partial<PricingSettings>;
    return {
      ...DEFAULT_PRICING_SETTINGS,
      ...parsed,
      vehicles: {
        ...DEFAULT_PRICING_SETTINGS.vehicles,
        ...(parsed.vehicles ?? {}),
      },
    };
  } catch {
    return DEFAULT_PRICING_SETTINGS;
  }
}

export function updatePricingSettings(settings: Partial<PricingSettings>): PricingSettings {
  const current = getPricingSettings();
  const merged: PricingSettings = {
    ...current,
    ...settings,
    vehicles: {
      ...current.vehicles,
      ...(settings.vehicles ?? {}),
    },
  };
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES ('pricing_settings', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(JSON.stringify(merged));
  return merged;
}

export function listLandmarks(): Landmark[] {
  const rows = toPlainList<{
    id: string;
    name: string;
    zone_id: ZoneId;
    category: LandmarkCategory;
    lat: number;
    lng: number;
    is_partner: number;
    keywords: string;
  }>(db.prepare("SELECT * FROM landmarks ORDER BY rowid ASC").all());

  return rows.map((r) => {
    let keywords: string[] = [];
    try {
      const parsed = JSON.parse(r.keywords);
      if (Array.isArray(parsed)) keywords = parsed.map(String);
    } catch {
      keywords = [];
    }
    return {
      id: r.id,
      name: r.name,
      zone_id: r.zone_id,
      category: r.category,
      lat: Number(r.lat),
      lng: Number(r.lng),
      is_partner: Boolean(r.is_partner),
      keywords,
    };
  });
}

export function createLandmark(input: Omit<Landmark, "id"> & { id?: string }): Landmark {
  const id = input.id?.trim() || `lm-${Date.now().toString(36)}`;
  db.prepare(`
    INSERT INTO landmarks (id, name, zone_id, category, lat, lng, is_partner, keywords)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    input.zone_id || "village_center",
    input.category || "hub",
    Number(input.lat),
    Number(input.lng),
    input.is_partner ? 1 : 0,
    JSON.stringify(input.keywords ?? []),
  );
  return {
    id,
    name: input.name.trim(),
    zone_id: input.zone_id || "village_center",
    category: input.category || "hub",
    lat: Number(input.lat),
    lng: Number(input.lng),
    is_partner: Boolean(input.is_partner),
    keywords: input.keywords ?? [],
  };
}

export function updateLandmark(id: string, input: Partial<Landmark>): Landmark | null {
  const existing = db.prepare("SELECT * FROM landmarks WHERE id = ?").get(id);
  if (!existing) return null;
  const list = listLandmarks();
  const prev = list.find((l) => l.id === id);
  if (!prev) return null;
  const next: Landmark = {
    ...prev,
    ...input,
    id,
  };
  db.prepare(`
    UPDATE landmarks
    SET name = ?, zone_id = ?, category = ?, lat = ?, lng = ?, is_partner = ?, keywords = ?
    WHERE id = ?
  `).run(
    next.name,
    next.zone_id,
    next.category,
    next.lat,
    next.lng,
    next.is_partner ? 1 : 0,
    JSON.stringify(next.keywords ?? []),
    id,
  );
  return next;
}

export function deleteLandmark(id: string): boolean {
  const res = db.prepare("DELETE FROM landmarks WHERE id = ?").run(id);
  return res.changes > 0;
}

function rowToDriver(row: Record<string, unknown>): Driver {
  const r = toPlain<{
    id: string;
    name: string;
    username: string | null;
    phone: string;
    national_id: string | null;
    document_name: string | null;
    document_preview: string | null;
    vehicle_type: VehicleType;
    plate_number: string;
    verification_status: DriverVerificationStatus;
    is_active: number;
    is_available: number;
    map_allowed: number;
    wallet_balance: number;
    lat: number | null;
    lng: number | null;
    location_updated_at: number | null;
    created_at: number;
  }>(row);

  return {
    id: r.id,
    name: r.name,
    username: r.username || undefined,
    phone: r.phone,
    nationalId: r.national_id || undefined,
    documentName: r.document_name || undefined,
    documentPreview: r.document_preview || undefined,
    vehicleType: r.vehicle_type,
    plateNumber: r.plate_number,
    verificationStatus: r.verification_status,
    isActive: Boolean(r.is_active),
    isAvailable: Boolean(r.is_available),
    mapAllowed: Boolean(r.map_allowed),
    walletBalance: Number(r.wallet_balance),
    liveLocation:
      r.lat !== null && r.lng !== null
        ? {
            lat: Number(r.lat),
            lng: Number(r.lng),
            updatedAt: Number(r.location_updated_at || r.created_at),
          }
        : undefined,
    createdAt: Number(r.created_at),
  };
}

export function listDrivers(): Driver[] {
  const rows = db.prepare("SELECT * FROM drivers ORDER BY created_at DESC").all() as Record<
    string,
    unknown
  >[];
  return rows.map(rowToDriver);
}

export function getDriverById(id: string): Driver | null {
  const row = db.prepare("SELECT * FROM drivers WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToDriver(row) : null;
}

function rowToRider(row: Record<string, unknown>): RiderAccount {
  const r = toPlain<{
    id: string;
    phone: string;
    name: string;
    avatar_data?: string | null;
    is_active: number;
    is_banned: number;
    map_allowed: number;
    created_at: number;
  }>(row);
  return {
    id: r.id,
    phone: r.phone,
    name: r.name,
    avatarData: r.avatar_data || undefined,
    isActive: Boolean(r.is_active),
    isBanned: Boolean(r.is_banned),
    mapAllowed: Boolean(r.map_allowed),
    createdAt: Number(r.created_at),
  };
}

export function listRiderAccounts(): RiderAccount[] {
  const rows = db.prepare("SELECT * FROM rider_accounts ORDER BY created_at DESC").all() as Record<
    string,
    unknown
  >[];
  return rows.map(rowToRider);
}

export function upsertRiderAccount(name: string, phone: string): RiderAccount {
  const normalizedPhone = normalizePhone(phone);
  const existing = db
    .prepare("SELECT * FROM rider_accounts WHERE phone = ?")
    .get(normalizedPhone) as Record<string, unknown> | undefined;
  if (existing) {
    const plain = rowToRider(existing);
    db.prepare("UPDATE rider_accounts SET name = ? WHERE id = ?").run(name.trim(), plain.id);
    return { ...plain, name: name.trim() };
  }
  const id = `rdr-${Date.now().toString(36)}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO rider_accounts (id, phone, name, is_active, is_banned, map_allowed, created_at)
    VALUES (?, ?, ?, 1, 0, 1, ?)
  `).run(id, normalizedPhone, name.trim(), now);
  return {
    id,
    phone: normalizedPhone,
    name: name.trim(),
    isActive: true,
    isBanned: false,
    mapAllowed: true,
    createdAt: now,
  };
}

export function registerRiderWithPassword(params: {
  name: string;
  phone: string;
  password: string;
}): { ok: true; rider: RiderAccount; driver: Driver | null } | { ok: false; error: string } {
  const cleanName = params.name.trim();
  const normalizedPhone = normalizePhone(params.phone);
  if (cleanName.length < 2) {
    return { ok: false, error: "يرجى إدخال الاسم الكامل (حرفان على الأقل)." };
  }
  if (!/^01[0125]\d{8}$/.test(normalizedPhone)) {
    return { ok: false, error: "رقم الموبايل يجب أن يكون 11 رقماً مصرياً صحيحاً." };
  }
  if (params.password.length < 6) {
    return { ok: false, error: "كلمة السر يجب أن تكون 6 أحرف على الأقل." };
  }

  const existing = db
    .prepare("SELECT * FROM rider_accounts WHERE phone = ?")
    .get(normalizedPhone) as (Record<string, unknown> & { password_hash?: string | null; is_banned?: number; is_active?: number; id?: string }) | undefined;

  if (existing && existing.password_hash) {
    return { ok: false, error: "رقم الموبايل مسجل بالفعل، استخدم تبويب «دخول»." };
  }

  const passHash = hashPasswordServer(params.password);
  let rider: RiderAccount;

  if (existing && existing.id) {
    db.prepare("UPDATE rider_accounts SET name = ?, password_hash = ? WHERE id = ?").run(
      cleanName,
      passHash,
      String(existing.id),
    );
    const updatedRow = db
      .prepare("SELECT * FROM rider_accounts WHERE id = ?")
      .get(String(existing.id)) as Record<string, unknown>;
    rider = rowToRider(updatedRow);
  } else {
    const id = `rdr-${Date.now().toString(36)}`;
    const now = Date.now();
    db.prepare(`
      INSERT INTO rider_accounts (id, phone, name, password_hash, is_active, is_banned, map_allowed, created_at)
      VALUES (?, ?, ?, ?, 1, 0, 1, ?)
    `).run(id, normalizedPhone, cleanName, passHash, now);
    const createdRow = db.prepare("SELECT * FROM rider_accounts WHERE id = ?").get(id) as Record<
      string,
      unknown
    >;
    rider = rowToRider(createdRow);
  }

  const matchedDriver = listDrivers().find((d) => normalizePhone(d.phone) === normalizedPhone) ?? null;
  return { ok: true, rider, driver: matchedDriver };
}

export function loginRiderWithPassword(params: {
  phone: string;
  password: string;
}): { ok: true; rider: RiderAccount; driver: Driver | null } | { ok: false; error: string } {
  const normalizedPhone = normalizePhone(params.phone);
  if (!/^01[0125]\d{8}$/.test(normalizedPhone)) {
    return { ok: false, error: "رقم الموبايل غير صحيح." };
  }
  if (!params.password || params.password.length < 6) {
    return { ok: false, error: "كلمة السر يجب أن تكون 6 أحرف على الأقل." };
  }

  const existing = db
    .prepare("SELECT * FROM rider_accounts WHERE phone = ?")
    .get(normalizedPhone) as (Record<string, unknown> & { password_hash?: string | null }) | undefined;

  const matchedDriver = listDrivers().find((d) => normalizePhone(d.phone) === normalizedPhone) ?? null;

  if (!existing) {
    return { ok: false, error: "رقم الموبايل غير مسجل. اختر «حساب جديد» للتسجيل." };
  }

  const plainRow = toPlain<{ id: string; password_hash?: string | null; is_banned: number; is_active: number }>(
    existing,
  );
  if (plainRow.is_banned || !plainRow.is_active) {
    return { ok: false, error: "تم إيقاف أو حظر هذا الحساب من قِبل الإدارة." };
  }

  if (plainRow.password_hash) {
    if (!verifyPasswordServer(params.password, plainRow.password_hash)) {
      return { ok: false, error: "كلمة السر غير صحيحة." };
    }
  } else {
    // Seamless migration for legacy accounts without password_hash
    db.prepare("UPDATE rider_accounts SET password_hash = ? WHERE id = ?").run(
      hashPasswordServer(params.password),
      plainRow.id,
    );
  }

  const rider = rowToRider(existing);
  return { ok: true, rider, driver: matchedDriver };
}

export function updateRiderProfileServer(params: {
  phone: string;
  avatarData?: string | null;
  currentPassword?: string;
  newPassword?: string;
}): { ok: true; rider: RiderAccount } | { ok: false; error: string } {
  const normalizedPhone = normalizePhone(params.phone);
  const row = db
    .prepare("SELECT * FROM rider_accounts WHERE phone = ?")
    .get(normalizedPhone) as Record<string, unknown> | undefined;
  if (!row) {
    return { ok: false, error: "الحساب غير موجود." };
  }
  const plain = toPlain<{ id: string; password_hash?: string | null }>(row);

  if (params.newPassword !== undefined && params.newPassword !== "") {
    if (params.newPassword.length < 6) {
      return { ok: false, error: "كلمة السر الجديدة يجب أن تكون 6 أحرف على الأقل." };
    }
    if (plain.password_hash) {
      if (!params.currentPassword || !verifyPasswordServer(params.currentPassword, plain.password_hash)) {
        return { ok: false, error: "كلمة السر الحالية غير صحيحة." };
      }
    }
    const nextHash = hashPasswordServer(params.newPassword);
    db.prepare("UPDATE rider_accounts SET password_hash = ? WHERE id = ?").run(nextHash, plain.id);
    db.prepare("UPDATE drivers SET password_hash = ? WHERE phone = ?").run(nextHash, normalizedPhone);
  }

  if (params.avatarData !== undefined) {
    db.prepare("UPDATE rider_accounts SET avatar_data = ? WHERE id = ?").run(
      params.avatarData ? String(params.avatarData) : null,
      plain.id,
    );
  }

  const updated = db.prepare("SELECT * FROM rider_accounts WHERE id = ?").get(plain.id) as Record<
    string,
    unknown
  >;
  return { ok: true, rider: rowToRider(updated) };
}

export function listAdminAccountsPublic(): Array<Omit<AdminAccount, "passwordHash">> {
  const rows = toPlainList<{
    id: string;
    username: string;
    national_id: string;
    is_owner: number;
    is_active: number;
    map_allowed: number;
    created_at: number;
  }>(
    db
      .prepare(
        "SELECT id, username, national_id, is_owner, is_active, map_allowed, created_at FROM admin_accounts ORDER BY created_at ASC",
      )
      .all(),
  );
  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    nationalId: r.national_id,
    isOwner: Boolean(r.is_owner),
    isActive: Boolean(r.is_active),
    mapAllowed: Boolean(r.map_allowed),
    createdAt: Number(r.created_at),
  }));
}

export function listOffersForOrder(orderId: string): DriverOffer[] {
  const rows = toPlainList<{
    id: string;
    order_id: string;
    driver_id: string;
    driver_name: string;
    vehicle_type: VehicleType;
    offered_price: number;
    eta_minutes: number;
    status: DriverOffer["status"];
    created_at: number;
  }>(db.prepare("SELECT * FROM ride_offers WHERE order_id = ? ORDER BY created_at DESC").all(orderId));
  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    driverId: r.driver_id,
    driverName: r.driver_name,
    vehicleType: r.vehicle_type,
    offeredPrice: Number(r.offered_price),
    etaMinutes: Number(r.eta_minutes),
    status: r.status,
    createdAt: Number(r.created_at),
  }));
}

function rowToOrder(row: Record<string, unknown>): Order {
  const r = toPlain<{
    id: string;
    created_at: number;
    service_type: ServiceType;
    vehicle_type: VehicleType;
    pickup_json: string;
    dropoff_json: string;
    extra_stops: number;
    delivery_notes: string | null;
    cash_order_amount: number | null;
    distance_km: number;
    estimated_trip_minutes: number | null;
    is_outside_village: number;
    night_surcharge_applied: number;
    raw_price: number;
    suggested_price: number;
    rider_offer_price: number;
    final_price: number;
    commission_amount: number;
    driver_net_amount: number;
    status: OrderStatus;
    customer_name: string;
    customer_phone: string;
    driver_id: string | null;
    driver_name: string | null;
    driver_lat: number | null;
    driver_lng: number | null;
    driver_loc_updated_at: number | null;
    rider_lat: number | null;
    rider_lng: number | null;
    rider_loc_updated_at: number | null;
    arrived_at: number | null;
    started_at: number | null;
    completed_at: number | null;
  }>(row);

  let pickup: Coordinates = { lat: MAP_CENTER.lat, lng: MAP_CENTER.lng, label: "نقطة الانطلاق" };
  let dropoff: Coordinates = { lat: MAP_CENTER.lat, lng: MAP_CENTER.lng, label: "نقطة الوصول" };
  try {
    pickup = JSON.parse(r.pickup_json) as Coordinates;
  } catch {
    // fallback
  }
  try {
    dropoff = JSON.parse(r.dropoff_json) as Coordinates;
  } catch {
    // fallback
  }

  return {
    id: r.id,
    createdAt: Number(r.created_at),
    serviceType: r.service_type,
    vehicleType: r.vehicle_type,
    pickup,
    dropoff,
    extraStops: Number(r.extra_stops || 0),
    deliveryNotes: r.delivery_notes || undefined,
    cashOrderAmount: r.cash_order_amount !== null ? Number(r.cash_order_amount) : undefined,
    distanceKm: Number(r.distance_km || 0),
    estimatedTripMinutes:
      r.estimated_trip_minutes !== null ? Number(r.estimated_trip_minutes) : undefined,
    isOutsideVillage: Boolean(r.is_outside_village),
    nightSurchargeApplied: Boolean(r.night_surcharge_applied),
    rawPrice: Number(r.raw_price || 0),
    suggestedPrice: Number(r.suggested_price || 0),
    riderOfferPrice: Number(r.rider_offer_price || 0),
    finalPrice: Number(r.final_price || 0),
    commissionAmount: Number(r.commission_amount || 0),
    driverNetAmount: Number(r.driver_net_amount || 0),
    status: r.status,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    driverId: r.driver_id || undefined,
    driverName: r.driver_name || undefined,
    driverLiveLocation:
      r.driver_lat !== null && r.driver_lng !== null
        ? {
            lat: Number(r.driver_lat),
            lng: Number(r.driver_lng),
            updatedAt: Number(r.driver_loc_updated_at || r.created_at),
          }
        : undefined,
    riderLiveLocation:
      r.rider_lat !== null && r.rider_lng !== null
        ? {
            lat: Number(r.rider_lat),
            lng: Number(r.rider_lng),
            updatedAt: Number(r.rider_loc_updated_at || r.created_at),
          }
        : undefined,
    offers: listOffersForOrder(r.id),
    arrivedAt: r.arrived_at !== null ? Number(r.arrived_at) : undefined,
    startedAt: r.started_at !== null ? Number(r.started_at) : undefined,
    completedAt: r.completed_at !== null ? Number(r.completed_at) : undefined,
  };
}

export function listOrders(statusFilter?: string): Order[] {
  const rows = statusFilter
    ? (db
        .prepare("SELECT * FROM rides_orders WHERE status = ? ORDER BY created_at DESC LIMIT 300")
        .all(statusFilter) as Record<string, unknown>[])
    : (db
        .prepare("SELECT * FROM rides_orders ORDER BY created_at DESC LIMIT 300")
        .all() as Record<string, unknown>[]);
  return rows.map(rowToOrder);
}

export function getOrderById(id: string): Order | null {
  const row = db.prepare("SELECT * FROM rides_orders WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToOrder(row) : null;
}

export function listWalletTransactions(driverId?: string): WalletTransaction[] {
  const rows = toPlainList<{
    id: string;
    driver_id: string;
    amount: number;
    type: WalletTransaction["type"];
    note: string;
    order_id: string | null;
    created_at: number;
  }>(
    driverId
      ? db
          .prepare("SELECT * FROM wallet_transactions WHERE driver_id = ? ORDER BY created_at DESC LIMIT 150")
          .all(driverId)
      : db.prepare("SELECT * FROM wallet_transactions ORDER BY created_at DESC LIMIT 200").all(),
  );
  return rows.map((r) => ({
    id: r.id,
    driverId: r.driver_id,
    amount: Number(r.amount),
    type: r.type,
    note: r.note,
    orderId: r.order_id || undefined,
    createdAt: Number(r.created_at),
  }));
}

export function acceptDriverOfferAtomic(orderId: string, offerId: string, driverId?: string): Order | null {
  const settings = getPricingSettings();
  db.exec("BEGIN IMMEDIATE");
  try {
    const order = getOrderById(orderId);
    if (!order) {
      db.exec("ROLLBACK");
      return null;
    }

    const offerRow = db
      .prepare("SELECT * FROM ride_offers WHERE id = ? AND order_id = ?")
      .get(offerId, orderId) as
      | {
          id: string;
          driver_id: string;
          driver_name: string;
          offered_price: number;
        }
      | undefined;

    const chosenDriverId = offerRow?.driver_id ?? driverId ?? order.driverId;
    const chosenDriver = chosenDriverId ? getDriverById(chosenDriverId) : null;
    const chosenDriverName = offerRow?.driver_name ?? chosenDriver?.name ?? order.driverName ?? "سائق";
    const agreedPrice = Number(offerRow?.offered_price ?? (order.riderOfferPrice || order.suggestedPrice || order.finalPrice));
    const commissionAmount = Number(((agreedPrice * settings.commissionPercent) / 100).toFixed(2));
    const driverNetAmount = Number((agreedPrice - commissionAmount).toFixed(2));

    if (offerRow) {
      db.prepare("UPDATE ride_offers SET status = 'accepted' WHERE id = ?").run(offerId);
      db.prepare("UPDATE ride_offers SET status = 'rejected' WHERE order_id = ? AND id != ?").run(
        orderId,
        offerId,
      );
    }

    db.prepare(`
      UPDATE rides_orders
      SET status = 'accepted',
          driver_id = ?,
          driver_name = ?,
          final_price = ?,
          commission_amount = ?,
          driver_net_amount = ?
      WHERE id = ?
    `).run(chosenDriverId ?? null, chosenDriverName, agreedPrice, commissionAmount, driverNetAmount, orderId);

    db.exec("COMMIT");
    return getOrderById(orderId);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function updateOrderStatusAtomic(
  orderId: string,
  status: OrderStatus,
  extras: {
    driverId?: string;
    arrivedAt?: number;
    startedAt?: number;
    completedAt?: number;
  } = {},
): Order | null {
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = getOrderById(orderId);
    if (!existing) {
      db.exec("ROLLBACK");
      return null;
    }

    if (status === "accepted") {
      const drvId = extras.driverId ?? existing.driverId;
      const drv = drvId ? getDriverById(drvId) : null;
      db.prepare("UPDATE rides_orders SET status = 'accepted', driver_id = ?, driver_name = ? WHERE id = ?").run(
        drvId ?? null,
        drv?.name ?? existing.driverName ?? "سائق",
        orderId,
      );
    } else if (status === "arrived") {
      db.prepare("UPDATE rides_orders SET status = 'arrived', arrived_at = ? WHERE id = ?").run(
        extras.arrivedAt ?? now,
        orderId,
      );
    } else if (status === "in_progress") {
      db.prepare("UPDATE rides_orders SET status = 'in_progress', started_at = ? WHERE id = ?").run(
        extras.startedAt ?? now,
        orderId,
      );
    } else if (status === "completed") {
      if (existing.status !== "completed") {
        const drvId = extras.driverId ?? existing.driverId;
        const commission = Number(existing.commissionAmount || 0);
        if (drvId && commission > 0) {
          db.prepare("UPDATE drivers SET wallet_balance = ROUND(wallet_balance - ?, 2) WHERE id = ?").run(
            commission,
            drvId,
          );
          db.prepare(`
            INSERT INTO wallet_transactions (id, driver_id, amount, type, note, order_id, created_at)
            VALUES (?, ?, ?, 'commission', ?, ?, ?)
          `).run(
            `tx-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            drvId,
            -commission,
            `خصم عمولة رحلة #${orderId}`,
            orderId,
            now,
          );

          // Auto-suspend driver if balance hits or drops below negative limit (default -35 EGP)
          const settings = getPricingSettings();
          const suspendLimit = Number.isFinite(settings.autoSuspendBalance)
            ? settings.autoSuspendBalance
            : -35;
          const updatedDrv = getDriverById(drvId);
          if (updatedDrv && updatedDrv.walletBalance <= suspendLimit && updatedDrv.verificationStatus !== "banned") {
            db.prepare(
              "UPDATE drivers SET verification_status = 'suspended', is_active = 0, is_available = 0 WHERE id = ?",
            ).run(drvId);
          }
        }
      }
      db.prepare("UPDATE rides_orders SET status = 'completed', completed_at = ? WHERE id = ?").run(
        extras.completedAt ?? now,
        orderId,
      );
    } else if (status === "cancelled") {
      // Zero-deduction cancellation policy
      db.prepare("UPDATE rides_orders SET status = 'cancelled' WHERE id = ?").run(orderId);
    }

    db.exec("COMMIT");
    return getOrderById(orderId);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function deleteRideOrderById(orderId: string): boolean {
  const res = db.prepare("DELETE FROM rides_orders WHERE id = ?").run(orderId);
  return res.changes > 0;
}

export function deleteFinishedRides(params: {
  scope?: "all" | "customer" | "driver";
  phone?: string;
  driverId?: string;
}): number {
  const scope = params.scope ?? "all";
  if (scope === "customer" && params.phone) {
    const normalized = normalizePhone(params.phone);
    const res = db
      .prepare(
        "DELETE FROM rides_orders WHERE status IN ('completed', 'cancelled') AND customer_phone = ?",
      )
      .run(normalized);
    return Number(res.changes || 0);
  }
  if (scope === "driver" && params.driverId) {
    const res = db
      .prepare(
        "DELETE FROM rides_orders WHERE status IN ('completed', 'cancelled') AND driver_id = ?",
      )
      .run(params.driverId);
    return Number(res.changes || 0);
  }
  const res = db
    .prepare("DELETE FROM rides_orders WHERE status IN ('completed', 'cancelled')")
    .run();
  return Number(res.changes || 0);
}

export function topUpDriverWalletAtomic(driverId: string, amount: number, note: string): Driver | null {
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const drv = getDriverById(driverId);
    if (!drv) {
      db.exec("ROLLBACK");
      return null;
    }
    db.prepare("UPDATE drivers SET wallet_balance = ROUND(wallet_balance + ?, 2) WHERE id = ?").run(
      amount,
      driverId,
    );
    db.prepare(`
      INSERT INTO wallet_transactions (id, driver_id, amount, type, note, created_at)
      VALUES (?, ?, ?, 'topup', ?, ?)
    `).run(
      `tx-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      driverId,
      amount,
      note || "شحن يدوي من الإدارة",
      now,
    );
    // Re-activate driver automatically if top-up brings balance above autoSuspendBalance (and not banned)
    const settings = getPricingSettings();
    const suspendLimit = Number.isFinite(settings.autoSuspendBalance)
      ? settings.autoSuspendBalance
      : -35;
    const afterTopUp = getDriverById(driverId);
    if (
      afterTopUp &&
      afterTopUp.verificationStatus === "suspended" &&
      afterTopUp.walletBalance > suspendLimit
    ) {
      db.prepare("UPDATE drivers SET verification_status = 'approved', is_active = 1 WHERE id = ?").run(
        driverId,
      );
    }
    db.exec("COMMIT");
    return getDriverById(driverId);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function toLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatArabicShortDate(date: Date): string {
  return date.toLocaleDateString("ar-EG", { day: "numeric", month: "numeric" });
}

function formatArabicWeekday(date: Date): string {
  return date.toLocaleDateString("ar-EG", { weekday: "short" });
}

function makeEmptyTotals(): EarningsTotals {
  return { tripsCount: 0, grossFare: 0, commission: 0, netEarnings: 0 };
}

function finalizeTotals(totals: EarningsTotals): EarningsTotals {
  return {
    tripsCount: totals.tripsCount,
    grossFare: roundCurrency(totals.grossFare),
    commission: roundCurrency(totals.commission),
    netEarnings: roundCurrency(totals.netEarnings),
  };
}

export function getDriverEarningsSummary(driverId: string): DriverEarningsSummary {
  const rows = toPlainList<{
    final_price: number;
    commission_amount: number;
    driver_net_amount: number;
    completed_at: number;
  }>(
    db
      .prepare(`
        SELECT final_price, commission_amount, driver_net_amount,
               COALESCE(completed_at, created_at) AS completed_at
        FROM rides_orders
        WHERE driver_id = ? AND status = 'completed'
      `)
      .all(driverId),
  );

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDayKey(todayMidnight);
  const msPerDay = 24 * 60 * 60 * 1000;

  const dailyBuckets: EarningsBucket[] = [];
  const dailyMap = new Map<string, EarningsBucket>();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayDate = new Date(todayMidnight.getTime() - offset * msPerDay);
    const key = toLocalDayKey(dayDate);
    const label = offset === 0 ? "اليوم" : offset === 1 ? "أمس" : formatArabicWeekday(dayDate);
    const bucket: EarningsBucket = {
      key,
      label,
      sublabel: formatArabicShortDate(dayDate),
      ...makeEmptyTotals(),
    };
    dailyBuckets.push(bucket);
    dailyMap.set(key, bucket);
  }

  const weeklyLabels = ["منذ 3 أسابيع", "منذ أسبوعين", "الأسبوع السابق", "الأسبوع الحالي"];
  const weeklyBuckets: EarningsBucket[] = [];
  for (let w = 3; w >= 0; w -= 1) {
    const startOffset = w * 7 + 6;
    const endOffset = w * 7;
    const startDate = new Date(todayMidnight.getTime() - startOffset * msPerDay);
    const endDate = new Date(todayMidnight.getTime() - endOffset * msPerDay);
    const idx = 3 - w;
    weeklyBuckets.push({
      key: `week-${w}`,
      label: weeklyLabels[idx],
      sublabel: `${formatArabicShortDate(startDate)} - ${formatArabicShortDate(endDate)}`,
      ...makeEmptyTotals(),
    });
  }

  const todayTotals = makeEmptyTotals();
  const thisWeekTotals = makeEmptyTotals();
  const allTimeTotals = makeEmptyTotals();

  for (const row of rows) {
    const gross = Number(row.final_price) || 0;
    const comm = Number(row.commission_amount) || 0;
    const net =
      Number(row.driver_net_amount) > 0 ? Number(row.driver_net_amount) : Math.max(0, gross - comm);

    allTimeTotals.tripsCount += 1;
    allTimeTotals.grossFare += gross;
    allTimeTotals.commission += comm;
    allTimeTotals.netEarnings += net;

    const ts = Number(row.completed_at);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const parsed = new Date(ts);
    const completedMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    const dayKey = toLocalDayKey(completedMidnight);
    const diffDays = Math.round((todayMidnight.getTime() - completedMidnight.getTime()) / msPerDay);

    if (dayKey === todayKey) {
      todayTotals.tripsCount += 1;
      todayTotals.grossFare += gross;
      todayTotals.commission += comm;
      todayTotals.netEarnings += net;
    }

    const dailyBucket = dailyMap.get(dayKey);
    if (dailyBucket) {
      dailyBucket.tripsCount += 1;
      dailyBucket.grossFare += gross;
      dailyBucket.commission += comm;
      dailyBucket.netEarnings += net;
    }

    if (diffDays >= 0 && diffDays < 7) {
      thisWeekTotals.tripsCount += 1;
      thisWeekTotals.grossFare += gross;
      thisWeekTotals.commission += comm;
      thisWeekTotals.netEarnings += net;
    }

    if (diffDays >= 0 && diffDays < 28) {
      const weekAge = Math.floor(diffDays / 7);
      const bucketIdx = 3 - weekAge;
      const weeklyBucket = weeklyBuckets[bucketIdx];
      if (weeklyBucket) {
        weeklyBucket.tripsCount += 1;
        weeklyBucket.grossFare += gross;
        weeklyBucket.commission += comm;
        weeklyBucket.netEarnings += net;
      }
    }
  }

  return {
    today: finalizeTotals(todayTotals),
    thisWeek: finalizeTotals(thisWeekTotals),
    allTime: finalizeTotals(allTimeTotals),
    daily: dailyBuckets.map((b) => ({ ...b, ...finalizeTotals(b) })),
    weekly: weeklyBuckets.map((b) => ({ ...b, ...finalizeTotals(b) })),
  };
}

export function getDbStats() {
  const totalLandmarks = (db.prepare("SELECT COUNT(*) AS cnt FROM landmarks").get() as { cnt: number }).cnt;
  const totalDrivers = (db.prepare("SELECT COUNT(*) AS cnt FROM drivers").get() as { cnt: number }).cnt;
  const totalRiders = (db.prepare("SELECT COUNT(*) AS cnt FROM rider_accounts").get() as { cnt: number }).cnt;
  const totalOrders = (db.prepare("SELECT COUNT(*) AS cnt FROM rides_orders").get() as { cnt: number }).cnt;
  return {
    dbFileName: path.basename(DB_PATH),
    dbExists: fs.existsSync(DB_PATH),
    totalLandmarks,
    totalDrivers,
    totalRiders,
    totalOrders,
  };
}
