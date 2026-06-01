// alboom — Integración con RevenueCat para suscripciones
// https://docs.revenuecat.com/docs/getting-started

import Purchases, { LOG_LEVEL } from 'react-native-purchases';
import { Platform } from 'react-native';

// API keys de RevenueCat — separadas por plataforma
// Test key (modo sandbox): cualquier plataforma
// Cuando vayas a producción, reemplaza estas con las "production" keys
// que obtienes en: RevenueCat Dashboard → Project Settings → API Keys
const RC_API_KEYS = {
  android: 'test_DmPnwTedTWhgiGVLDAwlROwkTWe', // TODO: reemplazar con production key Android
  ios:     'test_DmPnwTedTWhgiGVLDAwlROwkTWe', // TODO: reemplazar con production key iOS
};

// Nombres de productos configurados en Play Store / App Store + RevenueCat
// Estos IDs deben coincidir EXACTAMENTE con los SKUs creados en cada tienda
export const PRODUCT_IDS = {
  plus_monthly: 'alboom_plus_monthly',
  pro_monthly:  'alboom_pro_monthly',
};

// Identifier del "entitlement" definido en RevenueCat
// (típicamente "premium" — todo plan pago lo activa)
export const PREMIUM_ENTITLEMENT = 'premium';

let initialized = false;

/**
 * Inicializa el SDK de RevenueCat. Llamar una sola vez al arrancar la app
 * (después de que sepamos el `userId` de Supabase Auth).
 *
 * @param {string} userId  ID del usuario de Supabase Auth (para vincular compras al user)
 */
// RevenueCat crashea la app intencionalmente si se inicializa con una key de
// test en un build de release (preview/production). Detectamos esto para
// evitar el crash hasta que tengamos las production keys.
const isTestKey = (k) => typeof k === 'string' && k.startsWith('test_');

export async function initPurchases(userId) {
  if (initialized) {
    // Si ya está inicializado, solo cambiamos el usuario (logIn)
    if (userId) {
      try { await Purchases.logIn(userId); } catch (_) {}
    }
    return;
  }
  try {
    const apiKey = Platform.OS === 'ios' ? RC_API_KEYS.ios : RC_API_KEYS.android;
    if (!__DEV__ && isTestKey(apiKey)) {
      console.log('Purchases: skipping init (test API key in release build)');
      return;
    }
    if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    await Purchases.configure({ apiKey, appUserID: userId || null });
    initialized = true;
  } catch (e) {
    console.log('Purchases.configure error:', e?.message || e);
  }
}

/**
 * Devuelve `true` si el usuario actual tiene el entitlement premium activo.
 * Usar para gatear features de pago.
 */
export async function isPremium() {
  try {
    const info = await Purchases.getCustomerInfo();
    return !!info.entitlements.active[PREMIUM_ENTITLEMENT];
  } catch (e) {
    console.log('getCustomerInfo error:', e?.message || e);
    return false;
  }
}

/**
 * Obtiene los planes disponibles desde RevenueCat.
 * Devuelve un objeto con los packages (mensual, anual, etc).
 */
export async function getOfferings() {
  try {
    const offerings = await Purchases.getOfferings();
    return offerings.current || null;
  } catch (e) {
    console.log('getOfferings error:', e?.message || e);
    return null;
  }
}

/**
 * Inicia la compra de un producto específico.
 * @param {string} productId  uno de PRODUCT_IDS.plus_monthly | pro_monthly
 * @returns { success: boolean, customerInfo, error }
 */
export async function purchaseProduct(productId) {
  try {
    const products = await Purchases.getProducts([productId]);
    if (!products.length) {
      return { success: false, error: 'Producto no encontrado en la tienda. Verifica que esté configurado en Play Console / App Store.' };
    }
    const { customerInfo } = await Purchases.purchaseStoreProduct(products[0]);
    const premium = !!customerInfo.entitlements.active[PREMIUM_ENTITLEMENT];
    return { success: premium, customerInfo };
  } catch (e) {
    // El usuario cancela → e.userCancelled = true (no es realmente un error)
    if (e?.userCancelled) {
      return { success: false, cancelled: true };
    }
    return { success: false, error: e?.message || 'No se pudo completar la compra' };
  }
}

/**
 * Restaura compras previas — útil si el usuario cambió de dispositivo o
 * desinstaló y reinstaló la app. Debe estar visible en el paywall por
 * requisito de Apple (sino rechazan el app).
 */
export async function restorePurchases() {
  try {
    const customerInfo = await Purchases.restorePurchases();
    const premium = !!customerInfo.entitlements.active[PREMIUM_ENTITLEMENT];
    return { success: premium, customerInfo };
  } catch (e) {
    return { success: false, error: e?.message || 'No se pudo restaurar' };
  }
}
