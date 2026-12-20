import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { LocalEvent, Place } from '../types/domain';

interface IndiaMapProps {
  places: Place[];
  events: LocalEvent[];
  selectedPlaceId: string | null;
  highlightedPlaceIds?: string[];
  routeGeometry?: Array<[number, number]>;
  originPoint?: { label: string; coords: [number, number] } | null;
  orderedStopIds?: string[];
  showEvents?: boolean;
  showBenchmarks?: boolean;
  darkMode: boolean;
  onSelectPlace: (place: Place) => void;
  className?: string;
}

const INDIA_CENTER: [number, number] = [22.2, 79.2];
const INDIA_ZOOM = 5;

const INDIA_BOUNDS: L.LatLngBoundsExpression = [
  [7.8, 68.0],
  [34.5, 96.8],
];

function getPinColor(place: Place, isHighlighted: boolean): string {
  if (place.isBenchmarkHub || place.authenticity.band === 'tourist_trap') return '#f43f5e';
  if (isHighlighted) return '#f59e0b';
  if (place.authenticity.band === 'offbeat_gem') return '#14b8a6';
  return '#38bdf8';
}

export function IndiaMap({
  places,
  events,
  selectedPlaceId,
  highlightedPlaceIds = [],
  routeGeometry,
  originPoint,
  orderedStopIds = [],
  showEvents = true,
  showBenchmarks = true,
  darkMode,
  onSelectPlace,
  className = 'h-[520px]',
}: IndiaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectPlace);

  useEffect(() => {
    onSelectRef.current = onSelectPlace;
  }, [onSelectPlace]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: INDIA_CENTER,
      zoom: INDIA_ZOOM,
      minZoom: 4,
      maxZoom: 15,
      scrollWheelZoom: true,
    });

    map.fitBounds(INDIA_BOUNDS, { padding: [24, 38] });

    const markersGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = markersGroup;

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(INDIA_BOUNDS, { padding: [24, 38] });
    }, 180);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
      className: darkMode ? 'offbeat-tiles-dark' : 'offbeat-tiles-light',
    }).addTo(map);

    tileLayerRef.current = layer;
  }, [darkMode]);

  useEffect(() => {
    const map = mapRef.current;
    const group = markersLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const highlightSet = new Set(highlightedPlaceIds);
    const stopOrderMap = new Map<string, number>();
    orderedStopIds.forEach((id, idx) => stopOrderMap.set(id, idx + 1));

    const visiblePlaces = places.filter((p) => (showBenchmarks ? true : !p.isBenchmarkHub));

    // Render circuit road polyline if provided
    if (routeGeometry && routeGeometry.length >= 2) {
      L.polyline(routeGeometry, {
        color: '#14b8a6',
        weight: 4,
        opacity: 0.88,
        dashArray: '8 6',
      }).addTo(group);
    }

    if (originPoint) {
      const originIcon = L.divIcon({
        className: 'custom-origin-pin',
        html: `<div style="
          width:22px;height:22px;border-radius:9999px;
          background:#0f172a;color:#2dd4bf;font-size:10px;font-weight:700;
          display:flex;align-items:center;justify-content:center;
          border:2px solid #2dd4bf;box-shadow:0 0 0 3px rgba(20,184,166,0.28);
        ">S</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      L.marker(originPoint.coords, { icon: originIcon })
        .addTo(group)
        .bindTooltip(`<strong>Origin:</strong> ${originPoint.label}`, {
          className: 'offbeat-tooltip',
          direction: 'top',
          offset: [0, -8],
        });
    }

    for (const place of visiblePlaces) {
      const isSelected = place.id === selectedPlaceId;
      const stopNumber = stopOrderMap.get(place.id);
      const isHighlighted = highlightSet.has(place.id) || Boolean(stopNumber);
      const color = getPinColor(place, isHighlighted);
      const size = stopNumber ? 24 : isSelected ? 22 : isHighlighted ? 18 : 14;

      const icon = L.divIcon({
        className: 'custom-offbeat-pin',
        html: stopNumber
          ? `<div style="
              width:${size}px;height:${size}px;border-radius:9999px;
              background:#f59e0b;color:#090D14;font-size:11px;font-weight:700;
              display:flex;align-items:center;justify-content:center;
              border:2.5px solid ${darkMode ? '#090D14' : '#FFFFFF'};
              box-shadow:0 0 0 4px rgba(245,158,11,0.32);
            ">${stopNumber}</div>`
          : `<div style="
              width:${size}px;
              height:${size}px;
              border-radius:9999px;
              background:${color};
              border:2.5px solid ${darkMode ? '#090D14' : '#FFFFFF'};
              box-shadow:0 0 0 ${isSelected ? 4 : 2}px ${color}40;
              transition:transform 150ms ease;
            "></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const giBadge = place.giTag ? `<br/><span style="color:#2dd4bf;font-size:10px">${place.giTag}</span>` : '';
      const marker = L.marker([place.lat, place.lng], { icon })
        .addTo(group)
        .bindTooltip(
          `<strong>${place.name}</strong><br/><span style="opacity:0.82">${place.state} · Score ${place.authenticity.total}/100</span>${giBadge}`,
          { className: 'offbeat-tooltip', direction: 'top', offset: [0, -8] },
        );

      marker.on('click', () => {
        onSelectRef.current(place);
      });
    }

    if (showEvents) {
      for (const evt of events) {
        const eventIcon = L.divIcon({
          className: 'custom-event-pin',
          html: `<div style="
            width:10px;
            height:10px;
            transform:rotate(45deg);
            background:#f59e0b;
            border:2px solid ${darkMode ? '#090D14' : '#FFFFFF'};
            box-shadow:0 0 0 2px rgba(245,158,11,0.3);
          "></div>`,
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        });

        // Subtle ~4.5 km offset (fixed from 50 km offset bug so coastal pins stay accurate!)
        const em = L.marker([evt.lat + 0.042, evt.lng + 0.045], { icon: eventIcon })
          .addTo(group)
          .bindTooltip(
            `<strong>Event:</strong> ${evt.title}<br/><span style="opacity:0.78">${evt.placeName} · ${evt.monthOrCadence}</span>`,
            { className: 'offbeat-tooltip', direction: 'top', offset: [0, -6] },
          );

        const targetPlace = places.find((p) => p.id === evt.placeId);
        if (targetPlace) {
          em.on('click', () => onSelectRef.current(targetPlace));
        }
      }
    }

    if (routeGeometry && routeGeometry.length >= 2) {
      const bounds = L.latLngBounds(routeGeometry);
      map.flyToBounds(bounds, { padding: [44, 44], maxZoom: 8, duration: 0.75 });
    } else if (selectedPlaceId) {
      const target = places.find((p) => p.id === selectedPlaceId);
      if (target) {
        map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 7), { duration: 0.7 });
      }
    } else if (highlightedPlaceIds.length > 0) {
      const matched = visiblePlaces.filter((p) => highlightSet.has(p.id));
      if (matched.length === 1) {
        map.flyTo([matched[0].lat, matched[0].lng], 7, { duration: 0.7 });
      } else if (matched.length > 1) {
        const bounds = L.latLngBounds(matched.map((p) => [p.lat, p.lng] as [number, number]));
        map.flyToBounds(bounds, { padding: [48, 48], maxZoom: 7, duration: 0.7 });
      }
    }
  }, [places, events, selectedPlaceId, highlightedPlaceIds, routeGeometry, originPoint, orderedStopIds, showEvents, showBenchmarks, darkMode]);

  return (
    <div
      data-testid="india-map"
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-lg border border-slate-200/80 bg-white/88 px-3 py-1.5 text-[11px] text-slate-700 backdrop-blur-md dark:border-slate-700/70 dark:bg-slate-950/82 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal-500" aria-hidden="true" />
          Offbeat Gem
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" aria-hidden="true" />
          Authentic Local
        </span>
        {showEvents && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rotate-45 bg-amber-500" aria-hidden="true" />
            Local Event
          </span>
        )}
        {showBenchmarks && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
            Tourist Hub
          </span>
        )}
      </div>
    </div>
  );
}
