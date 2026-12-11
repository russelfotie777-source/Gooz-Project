"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useCheckout, type GeoPoint } from "./CheckoutContext";
import styles from "./CheckoutLocationMap.module.css";

// Where the map opens when nothing better is known: central Douala.
const FALLBACK_CENTER: GeoPoint = { lat: 4.0511, lng: 9.7679 };
// Beyond this, a GPS fix is too rough to trust blindly (indoors, on a
// computer without GPS): the shopper is asked to check the pin.
const APPROXIMATE_ACCURACY_M = 150;

const PIN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 26.9 16 41 16 41s15-14.1 15-25.2C31 7.6 24.3 1 16 1z" fill="#ff8a00" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15.5" r="5.5" fill="#fff"/></svg>`;

type GeoState = { status: "idle" | "locating" | "denied" | "unavailable"; accuracy?: number };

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
        setGeo({ status: "idle" });
        setPin({ lat: event.latlng.lat, lng: event.latlng.lng });
      });

      // The step's layout can still settle after mount (fonts, the cards
      // above): Leaflet must be told its container's real size.
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(containerRef.current);

      mapRef.current = map;
      setMapReady(true);
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [initialView, setPin]);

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
      setGeo({ status: "idle" });
      setPin({ lat, lng });
    });
    markerRef.current = marker;
  }, [mapReady, pin, setPin]);

  function locate() {
    if (!("geolocation" in navigator)) {
      setGeo({ status: "unavailable" });
      return;
    }
    setGeo({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        setPin(point);
        mapRef.current?.setView([point.lat, point.lng], 17);
        setGeo({ status: "idle", accuracy: position.coords.accuracy });
      },
      (error) => setGeo({ status: error.code === error.PERMISSION_DENIED ? "denied" : "unavailable" }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  const notice =
    geo.status === "denied"
      ? dict.checkout.locationDenied
      : geo.status === "unavailable"
        ? dict.checkout.locationUnavailable
        : geo.accuracy !== undefined && geo.accuracy > APPROXIMATE_ACCURACY_M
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
        {geo.status === "locating" ? dict.checkout.locating : dict.checkout.useMyLocation}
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
