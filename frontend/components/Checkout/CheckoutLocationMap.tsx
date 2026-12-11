"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Circle, Map as LeafletMap, Marker } from "leaflet";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useCheckout, type GeoPoint } from "./CheckoutContext";
import styles from "./CheckoutLocationMap.module.css";

// Where the map opens when nothing better is known: central Douala.
const FALLBACK_CENTER: GeoPoint = { lat: 4.0511, lng: 9.7679 };
// Beyond this, a fix is too rough to trust blindly (indoors, or a computer
// placed by its Wi-Fi network, often a few hundred metres off): the shopper
// is asked to check the pin.
const APPROXIMATE_ACCURACY_M = 50;
// The first fix is often coarse (network-based) and the GPS chip sharpens it
// over the next seconds: positions are followed until one is this precise,
// or until LOCATE_WINDOW_MS has passed, keeping the most precise one.
const GOOD_ACCURACY_M = 20;
const LOCATE_WINDOW_MS = 12000;

const PIN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 26.9 16 41 16 41s15-14.1 15-25.2C31 7.6 24.3 1 16 1z" fill="#ff8a00" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15.5" r="5.5" fill="#fff"/></svg>`;

type GeoState = { status: "idle" | "locating" | "denied" | "unavailable"; accuracy?: number };

/** The closer the fix, the closer the map zooms in on it. */
function zoomForAccuracy(accuracy: number): number {
  if (accuracy <= 50) return 17;
  if (accuracy <= 300) return 16;
  return 15;
}

/**
 * For a home delivery whose quartier isn't in the list: the shopper shares
 * their GPS position and/or places a pin (tap the map, drag the pin). The
 * pin is the point the delivery fee is computed from and sent with the order
 * (CheckoutContext's pin) — so they can also point somewhere other than
 * where they are, e.g. ordering from work for home.
 *
 * Leaflet touches `window` as soon as it's imported, so it's loaded only
 * once mounted in the browser, never during the server render.
 */
export default function CheckoutLocationMap() {
  const dict = useDictionary();
  const { pin, setPin, warehouse, neighborhoods, form } = useCheckout();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const accuracyCircleRef = useRef<Circle | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const watchTimerRef = useRef<number | null>(null);
  // The latest GPS fix, kept so it can be shown once the map exists: on a
  // slow connection the shopper can tap "use my location" before Leaflet
  // has loaded.
  const lastFixRef = useRef<{ point: GeoPoint; accuracy: number } | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [geo, setGeo] = useState<GeoState>({ status: "idle" });

  // Read once, when the map is created: the pin if one was already placed
  // (coming back to this step), else the quartier picked earlier, else the
  // warehouse's city.
  const [initialView] = useState(() => {
    if (pin) return { center: pin, zoom: 17 };
    const neighborhood = neighborhoods.find((n) => String(n.id) === form.neighborhoodId);
    if (neighborhood) return { center: { lat: neighborhood.latitude, lng: neighborhood.longitude }, zoom: 15 };
    if (warehouse) return { center: { lat: warehouse.latitude, lng: warehouse.longitude }, zoom: 13 };
    return { center: FALLBACK_CENTER, zoom: 13 };
  });

  // Ends a running "use my location", leaving the pin where it is. Also
  // called when the shopper moves the pin themselves, so a late GPS fix
  // never pulls it back. The accuracy circle goes with it.
  const stopLocating = useCallback((clearCircle: boolean) => {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    if (watchTimerRef.current !== null) window.clearTimeout(watchTimerRef.current);
    watchIdRef.current = null;
    watchTimerRef.current = null;
    if (clearCircle) {
      lastFixRef.current = null;
      accuracyCircleRef.current?.remove();
      accuracyCircleRef.current = null;
    }
  }, []);

  useEffect(() => () => stopLocating(true), [stopLocating]);

  /**
   * Centres the map on the latest fix, with a circle showing how far off it
   * may be, so a rough one is obvious. A no-op until the map exists.
   */
  const showLastFix = useCallback(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const fix = lastFixRef.current;
    if (!L || !map || !fix) return;
    const { point, accuracy } = fix;
    map.setView([point.lat, point.lng], zoomForAccuracy(accuracy));
    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.setLatLng([point.lat, point.lng]).setRadius(accuracy);
      return;
    }
    accuracyCircleRef.current = L.circle([point.lat, point.lng], {
      radius: accuracy,
      color: "#ff8a00",
      weight: 1,
      fillColor: "#ff8a00",
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(map);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    import("leaflet").then((L) => {
      if (cancelled || !containerRef.current) return;
      leafletRef.current = L;

      const map = L.map(containerRef.current, { zoomControl: true, attributionControl: true }).setView(
        [initialView.center.lat, initialView.center.lng],
        initialView.zoom
      );
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      map.on("click", (event) => {
        stopLocating(true);
        setGeo({ status: "idle" });
        setPin({ lat: event.latlng.lat, lng: event.latlng.lng });
      });

      // The step's layout can still settle after mount (fonts, the cards
      // above): Leaflet must be told its container's real size.
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(containerRef.current);

      mapRef.current = map;
      showLastFix();
      setMapReady(true);
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, [initialView, setPin, stopLocating, showLastFix]);

  // The marker follows the pin, whoever set it (tap, drag, GPS).
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map || !pin) return;

    if (markerRef.current) {
      markerRef.current.setLatLng([pin.lat, pin.lng]);
      return;
    }

    const marker = L.marker([pin.lat, pin.lng], {
      draggable: true,
      keyboard: false,
      icon: L.divIcon({ className: styles.pinIcon, html: PIN_SVG, iconSize: [32, 42], iconAnchor: [16, 42] }),
    }).addTo(map);
    marker.on("dragend", () => {
      const { lat, lng } = marker.getLatLng();
      stopLocating(true);
      setGeo({ status: "idle" });
      setPin({ lat, lng });
    });
    markerRef.current = marker;
  }, [mapReady, pin, setPin, stopLocating]);

  function locate() {
    if (!("geolocation" in navigator)) {
      setGeo({ status: "unavailable" });
      return;
    }
    stopLocating(true);
    setGeo({ status: "locating" });
    let bestAccuracy = Infinity;

    const finish = () => {
      stopLocating(false);
      setGeo(
        bestAccuracy === Infinity ? { status: "unavailable" } : { status: "idle", accuracy: bestAccuracy }
      );
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        if (accuracy >= bestAccuracy) return;
        bestAccuracy = accuracy;

        const point = { lat: latitude, lng: longitude };
        setPin(point);
        lastFixRef.current = { point, accuracy };
        showLastFix();

        if (accuracy <= GOOD_ACCURACY_M) finish();
        else setGeo({ status: "locating", accuracy });
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          stopLocating(true);
          setGeo({ status: "denied" });
        } else {
          finish();
        }
      },
      // maximumAge 0: never reuse a position cached from somewhere else.
      { enableHighAccuracy: true, timeout: LOCATE_WINDOW_MS, maximumAge: 0 }
    );
    watchTimerRef.current = window.setTimeout(finish, LOCATE_WINDOW_MS);
  }

  const notice =
    geo.status === "denied"
      ? dict.checkout.locationDenied
      : geo.status === "unavailable"
        ? dict.checkout.locationUnavailable
        : geo.status === "idle" && geo.accuracy !== undefined && geo.accuracy > APPROXIMATE_ACCURACY_M
          ? dict.checkout.locationApprox.replace("{meters}", String(Math.round(geo.accuracy)))
          : null;

  return (
    <div className={styles.wrapper}>
      <button type="button" className={styles.locateButton} onClick={locate} disabled={geo.status === "locating"}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={styles.locateIcon}>
          <circle cx="12" cy="12" r="4" fill="currentColor" />
          <path
            d="M12 2v3M12 19v3M2 12h3M19 12h3M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        {geo.status !== "locating"
          ? dict.checkout.useMyLocation
          : geo.accuracy === undefined
            ? dict.checkout.locating
            : dict.checkout.locationRefining.replace("{meters}", String(Math.round(geo.accuracy)))}
      </button>

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      <div ref={containerRef} className={styles.map} aria-label={dict.checkout.mapLabel} data-testid="delivery-map" />
      <p className={styles.hint}>{dict.checkout.mapHint}</p>
    </div>
  );
}
