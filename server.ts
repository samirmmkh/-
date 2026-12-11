import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createServer as createViteServer } from "vite";
import {
  acceptDriverOfferAtomic,
  createLandmark,
  db,
  deleteFinishedRides,
  deleteLandmark,
  deleteRideOrderById,
  getDbStats,
  getDriverById,
  getDriverEarningsSummary,
  getOrderById,
  getPricingSettings,
  hashPasswordServer,
  haversineKm,
  initDb,
  listAdminAccountsPublic,
  listDrivers,
  listLandmarks,
  listOrders,
  listRiderAccounts,
  listWalletTransactions,
  loginRiderWithPassword,
  MAP_CENTER,
  normalizeDigits,
  normalizePhone,
  registerRiderWithPassword,
  topUpDriverWalletAtomic,
  updateLandmark,
  updateOrderStatusAtomic,
  updatePricingSettings,
  updateRiderProfileServer,
  upsertRiderAccount,
  verifyPasswordServer,
} from "./server/db.ts";
import type {
  Coordinates,
  DriverVerificationStatus,
  OrderStatus,
  ServiceType,
  VehicleType,
} from "./src/types/app.ts";

initDb();

const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "6mb" }));

// CORS headers in case external capacitor/PWA clients connect
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// Health Check (/health and /api/health)
function handleHealth(_req: express.Request, res: express.Response) {
  res.json({
    ok: true,
    status: "ok",
    mode: "sqlite",
    village: "أبو غنيمة",
    center: MAP_CENTER,
    db: getDbStats(),
  });
}
app.get("/health", handleHealth);
app.get("/api/health", handleHealth);

// Landmarks (/landmarks and /api/landmarks)
app.get(["/landmarks", "/api/landmarks"], (_req, res) => {
  res.json({ landmarks: listLandmarks() });
});

app.post(["/landmarks", "/api/landmarks"], (req, res) => {
  const b = req.body || {};
  if (!b.name || !Number.isFinite(Number(b.lat)) || !Number.isFinite(Number(b.lng))) {
    res.status(400).json({ error: "بيانات المعلم غير مكتملة" });
    return;
  }
  const landmark = createLandmark({
    name: String(b.name),
    zone_id: b.zone_id === "neighboring_village" ? "neighboring_village" : "village_center",
    category: b.category || "hub",
    lat: Number(b.lat),
    lng: Number(b.lng),
    is_partner: Boolean(b.is_partner),
    keywords: Array.isArray(b.keywords) ? b.keywords.map(String) : [],
  });
  res.status(201).json({ landmark });
});

app.put(["/landmarks/:id", "/api/landmarks/:id"], (req, res) => {
  const updated = updateLandmark(String(req.params.id), req.body || {});
  if (!updated) {
    res.status(404).json({ error: "المعلم غير موجود" });
    return;
  }
  res.json({ landmark: updated });
});

app.delete(["/landmarks/:id", "/api/landmarks/:id"], (req, res) => {
  const deleted = deleteLandmark(String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: "المعلم غير موجود" });
    return;
  }
  res.json({ ok: true });
});

// Unified Auth (/api/auth/register, /api/auth/login, /api/auth/profile, and legacy /api/auth)
app.post("/api/auth/register", (req, res) => {
  const b = req.body || {};
  const result = registerRiderWithPassword({
    name: String(b.name || ""),
    phone: String(b.phone || ""),
    password: String(b.password || ""),
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ ok: true, rider: result.rider, driver: result.driver });
});

app.post("/api/auth/login", (req, res) => {
  const b = req.body || {};
  const result = loginRiderWithPassword({
    phone: String(b.phone || ""),
    password: String(b.password || ""),
  });
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }
  res.json({ ok: true, rider: result.rider, driver: result.driver });
});

app.put("/api/auth/profile", (req, res) => {
  const b = req.body || {};
  const phone = String(b.phone || "");
  if (!phone) {
    res.status(400).json({ error: "رقم الهاتف مطلوب" });
    return;
  }
  const result = updateRiderProfileServer({
    phone,
    avatarData: b.avatar_data !== undefined ? (b.avatar_data ? String(b.avatar_data) : null) : undefined,
    currentPassword: b.current_password !== undefined ? String(b.current_password) : undefined,
    newPassword: b.new_password !== undefined ? String(b.new_password) : undefined,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, rider: result.rider });
});

app.post(["/api/auth", "/auth/login"], (req, res) => {
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const phone = normalizePhone(String(b.phone || ""));
  if (name.length < 2 || phone.length < 10) {
    res.status(400).json({ error: "يرجى إدخال الاسم ورقم الهاتف الصحيح" });
    return;
  }
  const rider = upsertRiderAccount(name, phone);
  if (rider.isBanned || !rider.isActive) {
    res.status(403).json({ error: "تم إيقاف أو حظر هذا الحساب من قِبل الإدارة." });
    return;
  }
  const matchedDriver = listDrivers().find((d) => normalizePhone(d.phone) === phone) ?? null;
  res.json({ ok: true, rider, driver: matchedDriver });
});

// Drivers
app.get(["/api/drivers", "/drivers"], (_req, res) => {
  res.json({ drivers: listDrivers() });
});

app.post("/api/drivers", (req, res) => {
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const phone = normalizePhone(String(b.phone || ""));
  if (name.length < 2 || phone.length < 10) {
    res.status(400).json({ error: "يرجى إدخال اسم الكابتن ورقم الهاتف" });
    return;
  }
  const id = `drv-${Date.now().toString(36)}`;
  const now = Date.now();
  const vehicleType: VehicleType = ["motorcycle", "tuktuk", "car"].includes(b.vehicle_type)
    ? b.vehicle_type
    : "tuktuk";
  const verificationStatus: DriverVerificationStatus = [
    "pending",
    "approved",
    "suspended",
    "banned",
  ].includes(b.verification_status)
    ? b.verification_status
    : b.is_active === false
      ? "pending"
      : "approved";
  const isActive = b.is_active !== undefined ? Boolean(b.is_active) : verificationStatus === "approved";
  const passwordHash = b.password ? hashPasswordServer(String(b.password)) : null;

  db.prepare(`
    INSERT INTO drivers (
      id, name, username, password_hash, phone, national_id, vehicle_type, plate_number,
      verification_status, is_active, is_available, map_allowed, wallet_balance, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    b.username ? String(b.username).trim().toLowerCase() : null,
    passwordHash,
    phone,
    b.national_id ? normalizeDigits(String(b.national_id)) : null,
    vehicleType,
    String(b.plate_number || "").trim(),
    verificationStatus,
    isActive ? 1 : 0,
    b.is_available ? 1 : 0,
    b.map_allowed !== false ? 1 : 0,
    Number(b.wallet_balance || 0),
    now,
  );

  res.status(201).json({ driver: getDriverById(id) });
});

app.post(["/api/drivers/register", "/drivers/register"], (req, res) => {
  const b = req.body || {};
  const name = String(b.name || "").trim() || "كابتن مشواري";
  const phone = normalizePhone(String(b.phone || ""));
  const nationalId = normalizeDigits(String(b.national_id || ""));
  const plateNumber = String(b.plate_number || "").trim();
  const vehicleType: VehicleType = ["motorcycle", "tuktuk", "car"].includes(b.vehicle_type)
    ? b.vehicle_type
    : "tuktuk";

  if (phone.length < 10 || !/^\d{14}$/.test(nationalId) || plateNumber.length < 2) {
    res.status(400).json({ error: "يرجى التأكد من رقم الهاتف والرقم القومي (14 رقماً) ورقم اللوحة" });
    return;
  }

  const existing = listDrivers().find((d) => normalizePhone(d.phone) === phone);
  if (existing) {
    db.prepare(`
      UPDATE drivers
      SET name = ?, national_id = ?, vehicle_type = ?, plate_number = ?,
          document_name = COALESCE(?, document_name),
          document_preview = COALESCE(?, document_preview),
          verification_status = 'pending', is_active = 0, is_available = 0, map_allowed = 0
      WHERE id = ?
    `).run(
      name,
      nationalId,
      vehicleType,
      plateNumber,
      b.document_name ? String(b.document_name) : null,
      b.document_preview ? String(b.document_preview) : null,
      existing.id,
    );
    res.json({ driver: getDriverById(existing.id) });
    return;
  }

  const id = `drv-${Date.now().toString(36)}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO drivers (
      id, name, phone, national_id, document_name, document_preview, vehicle_type, plate_number,
      verification_status, is_active, is_available, map_allowed, wallet_balance, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0, 0, ?)
  `).run(
    id,
    name,
    phone,
    nationalId,
    b.document_name ? String(b.document_name) : null,
    b.document_preview ? String(b.document_preview) : null,
    vehicleType,
    plateNumber,
    now,
  );
  res.status(201).json({ driver: getDriverById(id) });
});

app.post("/drivers/login", (req, res) => {
  const b = req.body || {};
  const identifier = normalizeDigits(String(b.phone || b.username || "")).toLowerCase();
  const row = db
    .prepare("SELECT * FROM drivers WHERE phone = ? OR LOWER(COALESCE(username, '')) = ?")
    .get(normalizePhone(identifier), identifier) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(401).json({ error: "بيانات الكابتن غير مسجلة" });
    return;
  }
  const pass = String(b.password || "");
  if (row.password_hash && pass && !verifyPasswordServer(pass, String(row.password_hash))) {
    res.status(401).json({ error: "كلمة المرور غير صحيحة" });
    return;
  }
  res.json({ driver: getDriverById(String(row.id)) });
});

app.post(["/api/drivers/:id/availability", "/drivers/:id/availability"], (req, res) => {
  const id = String(req.params.id);
  const drv = getDriverById(id);
  if (!drv) {
    res.status(404).json({ error: "السائق غير موجود" });
    return;
  }
  const isAvailable = Boolean(req.body?.is_available);
  if (isAvailable && (!drv.isActive || drv.verificationStatus === "pending" || drv.verificationStatus === "banned")) {
    db.prepare("UPDATE drivers SET is_available = 0 WHERE id = ?").run(id);
    res.json({ driver: getDriverById(id) });
    return;
  }
  db.prepare("UPDATE drivers SET is_available = ? WHERE id = ?").run(isAvailable ? 1 : 0, id);
  res.json({ driver: getDriverById(id) });
});

app.post(["/api/drivers/:id/location", "/drivers/:id/location"], (req, res) => {
  const id = String(req.params.id);
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: "إحداثيات غير صالحة" });
    return;
  }
  const updatedAt = Number(req.body?.updated_at) || Date.now();
  db.prepare("UPDATE drivers SET lat = ?, lng = ?, location_updated_at = ? WHERE id = ?").run(
    lat,
    lng,
    updatedAt,
    id,
  );
  // Also update active rides assigned to this driver
  db.prepare(`
    UPDATE rides_orders
    SET driver_lat = ?, driver_lng = ?, driver_loc_updated_at = ?
    WHERE driver_id = ? AND status IN ('accepted', 'arrived', 'in_progress')
  `).run(lat, lng, updatedAt, id);

  res.json({ ok: true, lat, lng, updated_at: updatedAt });
});

app.get("/api/drivers/:id/earnings", (req, res) => {
  const id = String(req.params.id);
  const drv = getDriverById(id);
  if (!drv) {
    res.status(404).json({ error: "السائق غير موجود" });
    return;
  }
  res.json({ earnings: getDriverEarningsSummary(id) });
});

// Rides & Fare Estimate
app.get(["/api/rides", "/orders"], (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const list = listOrders(status);
  res.json({ rides: list, orders: list });
});

app.get("/orders/pending", (_req, res) => {
  const list = listOrders("pending");
  res.json({ rides: list, orders: list });
});

app.post(["/api/rides/estimate", "/calculate-fare"], (req, res) => {
  const b = req.body || {};
  const settings = getPricingSettings();
  const serviceType: ServiceType = b.service_type === "delivery" ? "delivery" : "ride";
  const vehicleType: VehicleType = ["motorcycle", "tuktuk", "car"].includes(b.vehicle_type)
    ? b.vehicle_type
    : "tuktuk";

  const pLat = Number(b.pickup_lat ?? b.pickup?.lat ?? MAP_CENTER.lat);
  const pLng = Number(b.pickup_lng ?? b.pickup?.lng ?? MAP_CENTER.lng);
  const dLat = Number(b.dropoff_lat ?? b.dropoff?.lat ?? MAP_CENTER.lat);
  const dLng = Number(b.dropoff_lng ?? b.dropoff?.lng ?? MAP_CENTER.lng);

  const distKm = Number(haversineKm(pLat, pLng, dLat, dLng).toFixed(2));
  const pickupOutside =
    b.pickup_zone === "neighboring_village" ||
    haversineKm(MAP_CENTER.lat, MAP_CENTER.lng, pLat, pLng) > settings.villageRadiusKm;
  const dropoffOutside =
    b.dropoff_zone === "neighboring_village" ||
    haversineKm(MAP_CENTER.lat, MAP_CENTER.lng, dLat, dLng) > settings.villageRadiusKm;
  const isOutsideVillage = pickupOutside || dropoffOutside;

  const vCfg = settings.vehicles[vehicleType];
  const minFare = serviceType === "delivery" ? settings.deliveryInternalFee : vCfg.minFare;
  let baseFare = !isOutsideVillage
    ? serviceType === "delivery"
      ? settings.deliveryInternalFee
      : vCfg.internalFlatRate
    : Math.max(minFare, distKm * vCfg.outsidePerKm);

  const extraStops = Math.max(0, Number(b.extra_stops || 0));
  const extraStopsFee = serviceType === "delivery" ? extraStops * settings.deliveryExtraStopFee : 0;

  const hour = new Date().getHours();
  let nightActive = false;
  if (settings.nightSurchargeMode === "always_on") {
    nightActive = true;
  } else if (settings.nightSurchargeMode === "auto") {
    nightActive =
      settings.nightStartHour > settings.nightEndHour
        ? hour >= settings.nightStartHour || hour < settings.nightEndHour
        : hour >= settings.nightStartHour && hour < settings.nightEndHour;
  }
  const nightSurcharge = nightActive ? settings.nightSurchargeAmount : 0;
  const rawPrice = Number((baseFare + extraStopsFee + nightSurcharge).toFixed(2));
  const finalPrice = Math.max(minFare, Math.round(rawPrice / 5) * 5);
  const commissionAmount = Number(((finalPrice * settings.commissionPercent) / 100).toFixed(2));
  const driverNetAmount = Number((finalPrice - commissionAmount).toFixed(2));

  res.json({
    distance_km: distKm,
    is_outside_village: isOutsideVillage,
    base_fare: Number(baseFare.toFixed(2)),
    extra_stops_fee: extraStopsFee,
    night_surcharge: nightSurcharge,
    night_surcharge_active: nightActive,
    raw_price: rawPrice,
    suggested_price: finalPrice,
    final_price: finalPrice,
    commission_amount: commissionAmount,
    driver_net_amount: driverNetAmount,
  });
});

app.post(["/api/rides", "/orders"], (req, res) => {
  const b = req.body || {};
  const id = `ORD-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString(36).slice(-4)}`;
  const now = Date.now();
  const serviceType: ServiceType = b.service_type === "delivery" ? "delivery" : "ride";
  const vehicleType: VehicleType = ["motorcycle", "tuktuk", "car"].includes(b.vehicle_type)
    ? b.vehicle_type
    : "tuktuk";

  const pickup: Coordinates = b.pickup && typeof b.pickup === "object"
    ? b.pickup
    : {
        lat: Number(b.pickup_lat ?? MAP_CENTER.lat),
        lng: Number(b.pickup_lng ?? MAP_CENTER.lng),
        label: String(b.pickup_label || "نقطة الانطلاق"),
        zone_id: b.pickup_zone || "village_center",
      };
  const dropoff: Coordinates = b.dropoff && typeof b.dropoff === "object"
    ? b.dropoff
    : {
        lat: Number(b.dropoff_lat ?? MAP_CENTER.lat),
        lng: Number(b.dropoff_lng ?? MAP_CENTER.lng),
        label: String(b.dropoff_label || "نقطة الوصول"),
        zone_id: b.dropoff_zone || "village_center",
      };

  const settings = getPricingSettings();
  const suggestedPrice = Number(b.suggested_price ?? b.final_price ?? 15);
  const riderOfferPrice = Number(b.rider_offer_price ?? b.offered_price ?? suggestedPrice);
  const finalPrice = Number(b.final_price ?? riderOfferPrice);
  const commissionAmount = Number(
    b.commission_amount ?? ((finalPrice * settings.commissionPercent) / 100).toFixed(2),
  );
  const driverNetAmount = Number(b.driver_net_amount ?? (finalPrice - commissionAmount).toFixed(2));

  db.prepare(`
    INSERT INTO rides_orders (
      id, created_at, service_type, vehicle_type, pickup_json, dropoff_json,
      extra_stops, delivery_notes, cash_order_amount, distance_km, estimated_trip_minutes,
      is_outside_village, night_surcharge_applied, raw_price, suggested_price,
      rider_offer_price, final_price, commission_amount, driver_net_amount,
      status, customer_name, customer_phone
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    id,
    now,
    serviceType,
    vehicleType,
    JSON.stringify(pickup),
    JSON.stringify(dropoff),
    Number(b.extra_stops || 0),
    b.delivery_notes ? String(b.delivery_notes) : null,
    b.cash_order_amount !== undefined && b.cash_order_amount !== null ? Number(b.cash_order_amount) : null,
    Number(b.distance_km || 0),
    b.estimated_trip_minutes ? Number(b.estimated_trip_minutes) : null,
    b.is_outside_village ? 1 : 0,
    b.night_surcharge_applied ? 1 : 0,
    Number(b.raw_price ?? suggestedPrice),
    suggestedPrice,
    riderOfferPrice,
    finalPrice,
    commissionAmount,
    driverNetAmount,
    String(b.customer_name || b.rider_name || "راكب القرية"),
    normalizePhone(String(b.customer_phone || "")),
  );

  const created = getOrderById(id);
  res.status(201).json({ ride: created, order: created });
});

// Offers
app.get(["/api/rides/:id/offers", "/orders/:id/offers"], (req, res) => {
  const order = getOrderById(String(req.params.id));
  if (!order) {
    res.status(404).json({ error: "الطلب غير موجود" });
    return;
  }
  res.json({ offers: order.offers ?? [] });
});

app.post(["/api/rides/:id/offers", "/orders/:id/offers"], (req, res) => {
  const orderId = String(req.params.id);
  const order = getOrderById(orderId);
  if (!order) {
    res.status(404).json({ error: "الطلب غير موجود" });
    return;
  }
  const b = req.body || {};
  const driverId = String(b.driver_id || "");
  const drv = driverId ? getDriverById(driverId) : null;
  const offerId = `OFR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const now = Date.now();
  const offeredPrice = Math.max(5, Number(b.offered_price ?? b.price ?? order.riderOfferPrice));
  const etaMinutes = Math.max(1, Number(b.eta_minutes ?? b.eta ?? 5));

  // Replace previous pending offer from same driver on this order
  db.prepare("DELETE FROM ride_offers WHERE order_id = ? AND driver_id = ?").run(orderId, driverId);
  db.prepare(`
    INSERT INTO ride_offers (id, order_id, driver_id, driver_name, vehicle_type, offered_price, eta_minutes, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    offerId,
    orderId,
    driverId,
    String(b.driver_name || drv?.name || "سائق"),
    drv?.vehicleType || b.vehicle_type || order.vehicleType,
    offeredPrice,
    etaMinutes,
    now,
  );

  const offer = {
    id: offerId,
    order_id: orderId,
    driver_id: driverId,
    driver_name: String(b.driver_name || drv?.name || "سائق"),
    vehicle_type: drv?.vehicleType || b.vehicle_type || order.vehicleType,
    offered_price: offeredPrice,
    eta_minutes: etaMinutes,
    status: "pending",
    created_at: now,
  };
  res.status(201).json({ offer });
});

app.post(["/api/rides/:id/accept", "/orders/:id/accept-offer"], (req, res) => {
  const orderId = String(req.params.id);
  const offerId = String(req.body?.offer_id || "");
  const driverId = req.body?.driver_id ? String(req.body.driver_id) : undefined;
  const updated = acceptDriverOfferAtomic(orderId, offerId, driverId);
  if (!updated) {
    res.status(404).json({ error: "الطلب غير موجود" });
    return;
  }
  res.json({ ride: updated, order: updated });
});

app.post(["/api/rides/:id/offers/:offerId/reject", "/orders/:id/offers/:offerId/reject"], (req, res) => {
  db.prepare("UPDATE ride_offers SET status = 'rejected' WHERE id = ? AND order_id = ?").run(
    String(req.params.offerId),
    String(req.params.id),
  );
  res.json({ ok: true });
});

// Order Status Transitions
app.post("/api/rides/:id/status", (req, res) => {
  const orderId = String(req.params.id);
  const status = String(req.body?.status || "") as OrderStatus;
  if (!["pending", "accepted", "arrived", "in_progress", "completed", "cancelled"].includes(status)) {
    res.status(400).json({ error: "حالة طلب غير صالحة" });
    return;
  }
  const updated = updateOrderStatusAtomic(orderId, status, {
    driverId: req.body?.driver_id ? String(req.body.driver_id) : undefined,
    arrivedAt: req.body?.arrived_at ? Number(req.body.arrived_at) : undefined,
    startedAt: req.body?.started_at ? Number(req.body.started_at) : undefined,
    completedAt: req.body?.completed_at ? Number(req.body.completed_at) : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: "الطلب غير موجود" });
    return;
  }
  res.json({ ride: updated, order: updated });
});

app.post("/orders/:id/accept", (req, res) => {
  const updated = updateOrderStatusAtomic(String(req.params.id), "accepted", {
    driverId: req.body?.driver_id ? String(req.body.driver_id) : undefined,
  });
  if (!updated) return res.status(404).json({ error: "الطلب غير موجود" });
  res.json({ order: updated });
});
app.post("/orders/:id/arrived", (req, res) => {
  const updated = updateOrderStatusAtomic(String(req.params.id), "arrived");
  if (!updated) return res.status(404).json({ error: "الطلب غير موجود" });
  res.json({ order: updated });
});
app.post("/orders/:id/start", (req, res) => {
  const updated = updateOrderStatusAtomic(String(req.params.id), "in_progress");
  if (!updated) return res.status(404).json({ error: "الطلب غير موجود" });
  res.json({ order: updated });
});
app.post("/orders/:id/complete", (req, res) => {
  const updated = updateOrderStatusAtomic(String(req.params.id), "completed", {
    driverId: req.body?.driver_id ? String(req.body.driver_id) : undefined,
  });
  if (!updated) return res.status(404).json({ error: "الطلب غير موجود" });
  res.json({ order: updated });
});
app.post("/orders/:id/cancel", (req, res) => {
  const updated = updateOrderStatusAtomic(String(req.params.id), "cancelled");
  if (!updated) return res.status(404).json({ error: "الطلب غير موجود" });
  res.json({ order: updated });
});

app.post(["/api/rides/:id/rider-location", "/orders/:id/rider-location"], (req, res) => {
  const orderId = String(req.params.id);
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: "إحداثيات غير صالحة" });
    return;
  }
  const updatedAt = Number(req.body?.updated_at) || Date.now();
  db.prepare(`
    UPDATE rides_orders
    SET rider_lat = ?, rider_lng = ?, rider_loc_updated_at = ?
    WHERE id = ?
  `).run(lat, lng, updatedAt, orderId);
  res.json({ ok: true });
});

// Delete trip history (clear finished rides BEFORE :id route)
app.delete(["/api/rides/history", "/api/admin/rides/finished"], (req, res) => {
  const scopeRaw = String(req.query.scope || req.body?.scope || "all");
  const scope = scopeRaw === "customer" || scopeRaw === "driver" ? scopeRaw : "all";
  const phone = typeof req.query.phone === "string" ? req.query.phone : req.body?.phone;
  const driverId = typeof req.query.driver_id === "string" ? req.query.driver_id : req.body?.driver_id;
  const deletedCount = deleteFinishedRides({
    scope,
    phone: phone ? String(phone) : undefined,
    driverId: driverId ? String(driverId) : undefined,
  });
  res.json({ ok: true, deletedCount });
});

app.delete(["/api/rides/:id", "/api/admin/rides/:id"], (req, res) => {
  const id = String(req.params.id);
  const deleted = deleteRideOrderById(id);
  if (!deleted) {
    res.status(404).json({ error: "الرحلة غير موجودة" });
    return;
  }
  res.json({ ok: true });
});

// Admin & Owner APIs
app.get(["/api/admin/overview", "/admin/overview"], (_req, res) => {
  res.json({
    drivers: listDrivers(),
    riders: listRiderAccounts(),
    rides: listOrders(),
    landmarks: listLandmarks(),
    settings: getPricingSettings(),
    transactions: listWalletTransactions(),
    admins: listAdminAccountsPublic(),
    db: getDbStats(),
  });
});

app.post(["/api/admin/setup", "/admin/setup-owner"], (req, res) => {
  const b = req.body || {};
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  const nationalId = normalizeDigits(String(b.national_id || ""));

  const count = (db.prepare("SELECT COUNT(*) AS cnt FROM admin_accounts").get() as { cnt: number }).cnt;
  if (count > 0) {
    res.status(409).json({ error: "تم إنشاء حساب المالك مسبقاً. استخدم تسجيل الدخول." });
    return;
  }
  if (username.length < 3 || password.length < 4 || !/^\d{14}$/.test(nationalId)) {
    res.status(400).json({ error: "يرجى إدخال اسم المستخدم وكلمة المرور والرقم القومي (14 رقماً)" });
    return;
  }

  const id = `adm-${Date.now().toString(36)}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO admin_accounts (id, username, national_id, password_hash, is_owner, is_active, map_allowed, created_at)
    VALUES (?, ?, ?, ?, 1, 1, 1, ?)
  `).run(id, username, nationalId, hashPasswordServer(password), now);

  res.status(201).json({
    admin: {
      id,
      username,
      national_id: nationalId,
      is_owner: true,
      is_active: true,
      map_allowed: true,
      created_at: now,
    },
  });
});

app.post(["/api/admin/login", "/admin/login"], (req, res) => {
  const b = req.body || {};
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  const nationalId = normalizeDigits(String(b.national_id || ""));

  const row = db
    .prepare("SELECT * FROM admin_accounts WHERE LOWER(username) = ?")
    .get(username) as
    | {
        id: string;
        username: string;
        national_id: string;
        password_hash: string;
        is_owner: number;
        is_active: number;
        map_allowed: number;
        created_at: number;
      }
    | undefined;

  if (!row) {
    res.status(401).json({ error: "اسم مستخدم الإدارة غير مسجل." });
    return;
  }
  if (!row.is_owner && !row.is_active) {
    res.status(403).json({ error: "حساب الإدارة هذا موقوف حالياً من قِبل المالك." });
    return;
  }
  if (normalizeDigits(row.national_id) !== nationalId) {
    res.status(401).json({ error: "رقم البطاقة القومي غير مطابق لهذا الحساب." });
    return;
  }
  if (!verifyPasswordServer(password, row.password_hash)) {
    res.status(401).json({ error: "كلمة المرور غير صحيحة." });
    return;
  }

  res.json({
    admin: {
      id: row.id,
      username: row.username,
      national_id: row.national_id,
      is_owner: Boolean(row.is_owner),
      is_active: Boolean(row.is_active),
      map_allowed: Boolean(row.map_allowed),
      created_at: Number(row.created_at),
    },
  });
});

app.post("/api/admin/admins", (req, res) => {
  const b = req.body || {};
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  const nationalId = normalizeDigits(String(b.national_id || ""));
  if (username.length < 3 || password.length < 4 || !/^\d{14}$/.test(nationalId)) {
    res.status(400).json({ error: "بيانات حساب الإدارة غير مكتملة" });
    return;
  }
  const id = `adm-${Date.now().toString(36)}`;
  const now = Date.now();
  try {
    db.prepare(`
      INSERT INTO admin_accounts (id, username, national_id, password_hash, is_owner, is_active, map_allowed, created_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      id,
      username,
      nationalId,
      hashPasswordServer(password),
      b.is_active !== false ? 1 : 0,
      b.map_allowed !== false ? 1 : 0,
      now,
    );
    res.status(201).json({ ok: true, id });
  } catch {
    res.status(409).json({ error: "اسم المستخدم مسجل بالفعل" });
  }
});

app.delete("/api/admin/admins/:id", (req, res) => {
  const id = String(req.params.id);
  const row = db.prepare("SELECT is_owner FROM admin_accounts WHERE id = ?").get(id) as
    | { is_owner: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: "الحساب غير موجود" });
    return;
  }
  if (row.is_owner) {
    res.status(403).json({ error: "لا يمكن حذف حساب المالك الأول نهائياً." });
    return;
  }
  db.prepare("DELETE FROM admin_accounts WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.post(["/api/admin/drivers/:id/status", "/admin/drivers/:id/activate"], (req, res) => {
  const id = String(req.params.id);
  const b = req.body || {};
  const status = String(b.verification_status || (b.is_active ? "approved" : "suspended"));
  const isApproved = status === "approved";
  const isActive = b.is_active !== undefined ? Boolean(b.is_active) : isApproved;
  const mapAllowed = b.map_allowed !== undefined ? Boolean(b.map_allowed) : isApproved;

  db.prepare(`
    UPDATE drivers
    SET verification_status = ?, is_active = ?, is_available = CASE WHEN ? = 1 THEN is_available ELSE 0 END, map_allowed = ?
    WHERE id = ?
  `).run(status, isActive ? 1 : 0, isActive ? 1 : 0, mapAllowed ? 1 : 0, id);
  res.json({ driver: getDriverById(id) });
});

app.post(["/api/admin/drivers/:id/wallet", "/admin/drivers/:id/wallet/topup"], (req, res) => {
  const id = String(req.params.id);
  const amount = Number(req.body?.amount);
  const note = String(req.body?.note || "شحن يدوي من الإدارة");
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: "مبلغ الشحن غير صالح" });
    return;
  }
  const driver = topUpDriverWalletAtomic(id, amount, note);
  if (!driver) {
    res.status(404).json({ error: "السائق غير موجود" });
    return;
  }
  res.json({ driver });
});

app.post(["/api/admin/passengers/:id/status", "/admin/passengers/:id/status"], (req, res) => {
  const id = String(req.params.id);
  const isBanned = Boolean(req.body?.is_banned);
  const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : !isBanned;
  db.prepare("UPDATE rider_accounts SET is_banned = ?, is_active = ?, map_allowed = ? WHERE id = ?").run(
    isBanned ? 1 : 0,
    isActive ? 1 : 0,
    isBanned ? 0 : 1,
    id,
  );
  res.json({ ok: true });
});

app.put(["/api/admin/settings", "/settings"], (req, res) => {
  const updated = updatePricingSettings(req.body || {});
  res.json({ settings: updated });
});

app.put(["/api/owner/users/:id", "/admin/users/:id"], (req, res) => {
  const id = String(req.params.id);
  const b = req.body || {};

  const drv = getDriverById(id);
  if (drv) {
    const nextStatus = b.verification_status ?? drv.verificationStatus ?? "approved";
    const nextActive = b.is_active !== undefined ? Boolean(b.is_active) : nextStatus === "approved";
    db.prepare(`
      UPDATE drivers
      SET name = COALESCE(?, name),
          phone = COALESCE(?, phone),
          password_hash = COALESCE(?, password_hash),
          verification_status = ?,
          vehicle_type = COALESCE(?, vehicle_type),
          plate_number = COALESCE(?, plate_number),
          is_active = ?
      WHERE id = ?
    `).run(
      b.name ? String(b.name).trim() : null,
      b.phone ? normalizePhone(String(b.phone)) : null,
      b.password ? hashPasswordServer(String(b.password)) : null,
      nextStatus,
      b.vehicle_type ?? null,
      b.plate_number !== undefined ? String(b.plate_number).trim() : null,
      nextActive ? 1 : 0,
      id,
    );
    res.json({ ok: true, driver: getDriverById(id) });
    return;
  }

  const riderRow = db.prepare("SELECT id FROM rider_accounts WHERE id = ?").get(id);
  if (riderRow) {
    const nextBanned = b.is_banned !== undefined ? Boolean(b.is_banned) : false;
    const nextActive = b.is_active !== undefined ? Boolean(b.is_active) : !nextBanned;
    db.prepare(`
      UPDATE rider_accounts
      SET name = COALESCE(?, name),
          phone = COALESCE(?, phone),
          is_banned = ?,
          is_active = ?
      WHERE id = ?
    `).run(
      b.name ? String(b.name).trim() : null,
      b.phone ? normalizePhone(String(b.phone)) : null,
      nextBanned ? 1 : 0,
      nextActive ? 1 : 0,
      id,
    );
    res.json({ ok: true });
    return;
  }

  const adminRow = db.prepare("SELECT id FROM admin_accounts WHERE id = ?").get(id);
  if (adminRow) {
    db.prepare(`
      UPDATE admin_accounts
      SET password_hash = COALESCE(?, password_hash),
          is_active = COALESCE(?, is_active)
      WHERE id = ?
    `).run(
      b.password ? hashPasswordServer(String(b.password)) : null,
      b.is_active !== undefined ? (b.is_active ? 1 : 0) : null,
      id,
    );
    res.json({ ok: true });
    return;
  }

  res.status(404).json({ error: "العضو غير موجود" });
});

app.delete(["/api/owner/users/:id", "/admin/users/:id"], (req, res) => {
  const id = String(req.params.id);
  const adminRow = db.prepare("SELECT is_owner FROM admin_accounts WHERE id = ?").get(id) as
    | { is_owner: number }
    | undefined;
  if (adminRow) {
    if (adminRow.is_owner) {
      res.status(403).json({ error: "لا يمكن حذف حساب المالك الأساسي." });
      return;
    }
    db.prepare("DELETE FROM admin_accounts WHERE id = ?").run(id);
    res.json({ ok: true });
    return;
  }
  db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
  db.prepare("DELETE FROM rider_accounts WHERE id = ?").run(id);
  res.json({ ok: true });
});

// Mount Vite in development or static dist in production
async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build not found. Run npm run build first.");
      }
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Meshwary SQLite server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
