import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, LocateFixed, Minus, Plus } from 'lucide-react';
import type { CameraSource, Incident, RoadSegment } from '../types.ts';

export interface MapHospital {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distanceKm?: number;
}

type MapLayerStyle = 'roadmap' | 'satellite' | 'terrain' | 'night';

const STORAGE_KEY = 'roadguard_map_style';

interface RiskMapProps {
  segments: RoadSegment[];
  incidents: Incident[];
  cameras?: CameraSource[];
  hospitals?: MapHospital[];
  routeCoords?: Array<[number, number]>;
  darkMode?: boolean;
  heightClass?: string;
  selectedSegmentId?: string | null;
  selectedIncidentId?: string | null;
  onSelectSegment?: (seg: RoadSegment) => void;
  onSelectIncident?: (inc: Incident) => void;
  focusCenter?: [number, number] | null;
  showLegend?: boolean;
}

// Classic Google Maps Traffic / Pin palette
function trafficColor(level: string): string {
  switch (level) {
    case 'critical':
      return '#EA4335'; // Google red
    case 'high':
      return '#F9AB00'; // Google amber
    case 'moderate':
      return '#4285F4'; // Google blue
    default:
      return '#34A853'; // Google green
  }
}

function trafficBadgeBg(level: string): string {
  switch (level) {
    case 'critical':
      return 'background:#FCE8E6;color:#C5221F;';
    case 'high':
      return 'background:#FEF7E0;color:#B06000;';
    case 'moderate':
      return 'background:#E8F0FE;color:#1967D2;';
    default:
      return 'background:#E6F4EA;color:#137333;';
  }
}

function createTeardropPin(color: string, selected: boolean): L.DivIcon {
  const width = selected ? 38 : 30;
  const height = selected ? 46 : 38;
  const halo = selected
    ? `<circle cx="19" cy="18" r="17" fill="${color}" fill-opacity="0.22" stroke="#1A73E8" stroke-width="1.5" />`
    : '';
  const svg = selected
    ? `<svg width="${width}" height="${height}" viewBox="0 0 38 46" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 3px 5px rgba(0,0,0,0.34));">
        ${halo}
        <path d="M19 3C11.27 3 5 9.27 5 17c0 10.25 14 25 14 25s14-14.75 14-25C33 9.27 26.73 3 19 3z" fill="${color}" stroke="#FFFFFF" stroke-width="2.2"/>
        <circle cx="19" cy="17" r="5.5" fill="#FFFFFF"/>
        <circle cx="19" cy="17" r="2.2" fill="${color}"/>
      </svg>`
    : `<svg width="${width}" height="${height}" viewBox="0 0 30 38" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.32));">
        <path d="M15 2C8.92 2 4 6.92 4 13c0 8.2 11 21 11 21s11-12.8 11-21C26 6.92 21.08 2 15 2z" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>
        <circle cx="15" cy="13" r="4.4" fill="#FFFFFF"/>
      </svg>`;

  return L.divIcon({
    className: 'rg-gmap-divicon',
    html: svg,
    iconSize: [width, height],
    iconAnchor: [width / 2, height - 2],
    popupAnchor: [0, -(height - 4)],
    tooltipAnchor: [0, -(height - 6)],
  });
}

function createHospitalIcon(): L.DivIcon {
  const html = `
    <div style="
      width:26px;height:26px;border-radius:7px;
      background:#0F9D58;border:2px solid #FFFFFF;
      box-shadow:0 2px 6px rgba(0,0,0,0.32);
      display:flex;align-items:center;justify-content:center;
      color:#FFFFFF;font-family:'Plus Jakarta Sans',system-ui,sans-serif;
      font-weight:800;font-size:13px;line-height:1;
    ">H</div>`;
  return L.divIcon({
    className: 'rg-gmap-divicon',
    html,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14],
    tooltipAnchor: [0, -14],
  });
}

function createCameraIcon(active: boolean): L.DivIcon {
  const ring = active ? '#00ACC1' : '#80868B';
  const html = `
    <div style="
      width:22px;height:22px;border-radius:9999px;
      background:#FFFFFF;border:2px solid ${ring};
      box-shadow:0 1px 4px rgba(0,0,0,0.28);
      display:flex;align-items:center;justify-content:center;
    ">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${ring}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
        <path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2" ry="2"/>
      </svg>
    </div>`;
  return L.divIcon({
    className: 'rg-gmap-divicon',
    html,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    tooltipAnchor: [0, -12],
  });
}

function buildBasemapLayers(style: MapLayerStyle): L.Layer[] {
  if (style === 'satellite') {
    return [
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics',
          maxNativeZoom: 18,
          maxZoom: 19,
        }
      ),
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 18, maxZoom: 19, opacity: 0.85 }
      ),
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 18, maxZoom: 19, opacity: 0.95 }
      ),
    ];
  }
  if (style === 'terrain') {
    return [
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom',
          maxNativeZoom: 18,
          maxZoom: 19,
        }
      ),
    ];
  }
  if (style === 'night') {
    return [
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap',
          maxNativeZoom: 16,
          maxZoom: 19,
        }
      ),
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 16, maxZoom: 19, opacity: 0.92 }
      ),
    ];
  }
  // Default: Google Maps Classic Roadmap aesthetic (Esri World Street Map — no API key required)
  return [
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, USGS, OpenStreetMap',
        maxNativeZoom: 18,
        maxZoom: 19,
      }
    ),
  ];
}

const LAYER_OPTIONS: Array<{
  id: MapLayerStyle;
  label: string;
  swatchClass: string;
}> = [
  { id: 'roadmap', label: 'Map', swatchClass: 'rg-swatch-roadmap' },
  { id: 'satellite', label: 'Satellite', swatchClass: 'rg-swatch-satellite' },
  { id: 'terrain', label: 'Terrain', swatchClass: 'rg-swatch-terrain' },
  { id: 'night', label: 'Night', swatchClass: 'rg-swatch-night' },
];

function readSavedStyle(): MapLayerStyle {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'roadmap' || v === 'satellite' || v === 'terrain' || v === 'night') return v;
  } catch {
    // ignore storage errors
  }
  return 'roadmap';
}

export function RiskMap({
  segments,
  incidents,
  cameras = [],
  hospitals = [],
  routeCoords,
  heightClass = 'h-[420px]',
  selectedSegmentId,
  selectedIncidentId,
  onSelectSegment,
  onSelectIncident,
  focusCenter,
  showLegend = true,
}: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapGroupRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const lastBoundsRef = useRef<L.LatLngBounds | null>(null);

  const [mapStyle, setMapStyle] = useState<MapLayerStyle>(() => readSavedStyle());
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  const handleStyleChange = (next: MapLayerStyle) => {
    setMapStyle(next);
    setLayerMenuOpen(false);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const fitAll = useCallback(() => {
    const map = mapRef.current;
    const bounds = lastBoundsRef.current;
    if (map && bounds && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
    }
  }, []);

  const zoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, []);

  const zoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const defaultCenter: [number, number] =
      segments.length > 0 ? [segments[0].lat, segments[0].lng] : [11.0168, 76.9558];

    const map = L.map(containerRef.current, {
      center: defaultCenter,
      zoom: 13,
      zoomControl: false,
      attributionControl: true,
    });

    const basemapGroup = L.layerGroup().addTo(map);
    buildBasemapLayers(mapStyle).forEach((l) => l.addTo(basemapGroup));
    basemapGroupRef.current = basemapGroup;

    L.control.scale({ position: 'bottomright', imperial: false, maxWidth: 96 }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    map.on('click', () => setLayerMenuOpen(false));
    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      basemapGroupRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap basemap layer cleanly when user switches Map / Satellite / Terrain / Night
  useEffect(() => {
    const basemapGroup = basemapGroupRef.current;
    if (!basemapGroup) return;
    basemapGroup.clearLayers();
    buildBasemapLayers(mapStyle).forEach((l) => l.addTo(basemapGroup));
  }, [mapStyle]);

  useEffect(() => {
    if (focusCenter && mapRef.current) {
      mapRef.current.setView(focusCenter, 14, { animate: true });
    }
  }, [focusCenter]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];
    const casingColor = mapStyle === 'night' || mapStyle === 'satellite' ? 'rgba(15,23,42,0.72)' : '#FFFFFF';

    // Risk corridors styled like Google Maps Traffic layer (cased vivid polylines)
    segments.forEach((seg) => {
      const color = trafficColor(seg.riskLevel);
      const isSelected = seg.id === selectedSegmentId;
      const pts: [number, number][] = [
        [seg.lat, seg.lng],
        [seg.endLat, seg.endLng],
      ];

      // Selection halo
      if (isSelected) {
        L.polyline(pts, {
          color: '#1A73E8',
          weight: 14,
          opacity: 0.28,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
      }

      // Crisp road casing
      L.polyline(pts, {
        color: casingColor,
        weight: isSelected ? 10 : seg.riskLevel === 'critical' ? 9 : 7,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(group);

      // Inner Google Traffic stroke
      const line = L.polyline(pts, {
        color,
        weight: isSelected ? 6.5 : seg.riskLevel === 'critical' ? 5.5 : 4.5,
        opacity: 0.98,
        lineCap: 'round',
        lineJoin: 'round',
      });
      line.bindTooltip(
        `<div style="font-size:12px;line-height:1.45;color:#202124;">
          <div style="font-weight:700;margin-bottom:2px;">${escapeHtml(seg.name)}</div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="padding:1px 6px;border-radius:4px;font-size:11px;font-weight:600;text-transform:capitalize;${trafficBadgeBg(seg.riskLevel)}">${escapeHtml(seg.riskLevel)}</span>
            <span style="font-family:'IBM Plex Mono',monospace;font-weight:600;color:#202124;">${seg.riskScore}/100</span>
            <span style="color:#5F6368;font-size:11px;">${escapeHtml(seg.dataSource.replace(/_/g, ' '))}</span>
          </div>
        </div>`,
        { sticky: true, className: 'rg-gmap-tooltip' }
      );
      line.on('click', () => onSelectSegment?.(seg));
      line.addTo(group);
      boundsPoints.push(pts[0], pts[1]);
    });

    // Google Directions style navigation route (deep blue casing + vivid #4285F4 stroke)
    if (routeCoords && routeCoords.length >= 2) {
      L.polyline(routeCoords, {
        color: '#174EA6',
        weight: 9,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(group);
      L.polyline(routeCoords, {
        color: '#4285F4',
        weight: 5.5,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      routeCoords.forEach((pt) => boundsPoints.push(pt));
    }

    // Teardrop incident pins
    incidents.forEach((inc) => {
      const level = inc.severity === 'medium' ? 'moderate' : inc.severity;
      const color = trafficColor(level);
      const isSelected = inc.id === selectedIncidentId;

      const marker = L.marker([inc.lat, inc.lng], {
        icon: createTeardropPin(color, isSelected),
        zIndexOffset: isSelected ? 600 : inc.severity === 'critical' ? 400 : 200,
      });
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;color:#202124;min-width:190px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <span style="padding:2px 6px;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;${trafficBadgeBg(level)}">${escapeHtml(inc.severity)}</span>
            <span style="font-size:10px;color:#5F6368;text-transform:capitalize;">${escapeHtml(inc.status.replace(/_/g, ' '))}</span>
          </div>
          <div style="font-weight:700;font-size:13px;color:#202124;margin-bottom:2px;">${escapeHtml(inc.title)}</div>
          <div style="color:#5F6368;font-size:11px;">${escapeHtml(inc.locationLabel)}</div>
        </div>`,
        { className: 'rg-gmap-popup' }
      );
      marker.on('click', () => onSelectIncident?.(inc));
      marker.addTo(group);
      boundsPoints.push([inc.lat, inc.lng]);
    });

    // Camera badges
    cameras.forEach((cam) => {
      const marker = L.marker([cam.lat, cam.lng], {
        icon: createCameraIcon(cam.status === 'active'),
        zIndexOffset: 100,
      });
      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.4;color:#202124;">
          <div style="font-weight:700;">${escapeHtml(cam.name)}</div>
          <div style="color:#5F6368;text-transform:capitalize;">Camera · ${escapeHtml(cam.status.replace(/_/g, ' '))}</div>
        </div>`,
        { className: 'rg-gmap-tooltip' }
      );
      marker.addTo(group);
    });

    // Google-style Hospital H badges
    hospitals.forEach((h) => {
      const marker = L.marker([h.lat, h.lng], {
        icon: createHospitalIcon(),
        zIndexOffset: 300,
      });
      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.4;color:#202124;">
          <div style="font-weight:700;">${escapeHtml(h.name)}</div>
          <div style="color:#0F9D58;font-weight:600;">Hospital${h.distanceKm !== undefined ? ` · ${h.distanceKm} km` : ''}</div>
        </div>`,
        { className: 'rg-gmap-tooltip' }
      );
      marker.addTo(group);
      boundsPoints.push([h.lat, h.lng]);
    });

    if (boundsPoints.length > 0) {
      const bounds = L.latLngBounds(boundsPoints);
      lastBoundsRef.current = bounds;
      if (!focusCenter) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
    } else {
      lastBoundsRef.current = null;
    }
  }, [
    segments,
    incidents,
    cameras,
    hospitals,
    routeCoords,
    selectedSegmentId,
    selectedIncidentId,
    onSelectSegment,
    onSelectIncident,
    focusCenter,
    mapStyle,
  ]);

  const hasFeatures =
    segments.length > 0 || incidents.length > 0 || cameras.length > 0 || hospitals.length > 0;

  const previewOption =
    LAYER_OPTIONS.find((o) => o.id === (mapStyle === 'satellite' ? 'roadmap' : 'satellite')) ||
    LAYER_OPTIONS[1];

  return (
    <div
      className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 dark:border-[#1E2D44] shadow-sm z-0 rg-gmap rg-map-${mapStyle}`}
    >
      <div ref={containerRef} className="w-full h-full" />

      {/* Top-left crisp Google Maps style Traffic & Layer Legend */}
      {showLegend && (
        <div className="absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-white/95 text-[#3C4043] border border-[#DADCE0] shadow-[0_1px_4px_rgba(0,0,0,0.18)] text-[11px] font-medium max-w-[calc(100%-24px)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1 rounded-full bg-[#EA4335]" aria-hidden="true" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1 rounded-full bg-[#F9AB00]" aria-hidden="true" />
            High
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1 rounded-full bg-[#4285F4]" aria-hidden="true" />
            Moderate
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1 rounded-full bg-[#34A853]" aria-hidden="true" />
            Low
          </span>
          {cameras.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-white border-2 border-[#00ACC1]" aria-hidden="true" />
              Camera
            </span>
          )}
          {hospitals.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#0F9D58] text-white text-[9px] font-bold flex items-center justify-center leading-none" aria-hidden="true">
                H
              </span>
              Hospital
            </span>
          )}
          {routeCoords && routeCoords.length >= 2 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-1 rounded-full bg-[#4285F4] ring-1 ring-[#174EA6]" aria-hidden="true" />
              Route
            </span>
          )}
        </div>
      )}

      {/* Bottom-left Google Maps Layers Thumbnail Switcher */}
      <div className="absolute bottom-4 left-3 z-[400] flex items-end gap-2">
        <button
          type="button"
          onClick={() => setLayerMenuOpen((v) => !v)}
          aria-expanded={layerMenuOpen}
          aria-label="Toggle map layers"
          title="Map layers"
          className={`relative w-[62px] h-[62px] rounded-lg overflow-hidden border-2 border-white shadow-[0_2px_6px_rgba(0,0,0,0.3)] cursor-pointer transition-transform hover:scale-[1.03] ${previewOption.swatchClass}`}
        >
          <span className="absolute inset-x-0 bottom-0 py-0.5 bg-gradient-to-t from-black/75 via-black/45 to-transparent text-white text-[10px] font-semibold flex items-center justify-center gap-1">
            <Layers className="w-2.5 h-2.5" aria-hidden="true" />
            Layers
          </span>
        </button>

        {layerMenuOpen && (
          <div className="flex items-center gap-2 p-2 rounded-xl bg-white border border-[#DADCE0] shadow-[0_4px_16px_rgba(0,0,0,0.22)] rg-scale-in">
            {LAYER_OPTIONS.map((opt) => {
              const active = mapStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleStyleChange(opt.id)}
                  className="flex flex-col items-center gap-1 group cursor-pointer"
                >
                  <span
                    className={`w-12 h-12 rounded-md border-2 transition-all ${opt.swatchClass} ${
                      active
                        ? 'border-[#1A73E8] shadow-[0_0_0_1px_#1A73E8]'
                        : 'border-[#DADCE0] group-hover:border-[#5F6368]'
                    }`}
                  />
                  <span
                    className={`text-[10px] font-semibold leading-none ${
                      active ? 'text-[#1A73E8]' : 'text-[#3C4043]'
                    }`}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom-right signature Google Maps stacked white controls (Fit / Zoom) */}
      <div className="absolute bottom-9 right-3 z-[400] flex flex-col items-end gap-2">
        {hasFeatures && (
          <button
            type="button"
            onClick={fitAll}
            title="Recenter and fit all features"
            aria-label="Recenter and fit all features"
            className="w-9 h-9 rounded-sm bg-white hover:bg-[#F8F9FA] text-[#5F6368] hover:text-[#202124] shadow-[0_1px_4px_rgba(0,0,0,0.3)] flex items-center justify-center cursor-pointer transition-colors"
          >
            <LocateFixed className="w-[17px] h-[17px]" aria-hidden="true" />
          </button>
        )}
        <div className="flex flex-col rounded-sm bg-white shadow-[0_1px_4px_rgba(0,0,0,0.3)] overflow-hidden">
          <button
            type="button"
            onClick={zoomIn}
            title="Zoom in"
            aria-label="Zoom in"
            className="w-9 h-9 hover:bg-[#F8F9FA] text-[#5F6368] hover:text-[#202124] flex items-center justify-center cursor-pointer transition-colors border-b border-[#E6E6E6]"
          >
            <Plus className="w-[17px] h-[17px]" strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={zoomOut}
            title="Zoom out"
            aria-label="Zoom out"
            className="w-9 h-9 hover:bg-[#F8F9FA] text-[#5F6368] hover:text-[#202124] flex items-center justify-center cursor-pointer transition-colors"
          >
            <Minus className="w-[17px] h-[17px]" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Clean empty overlay when no geospatial records match */}
      {!hasFeatures && (
        <div className="absolute inset-0 z-[350] flex items-center justify-center pointer-events-none p-4">
          <div className="px-4 py-2.5 rounded-lg bg-white/95 text-[#3C4043] border border-[#DADCE0] text-xs font-medium shadow-[0_2px_8px_rgba(0,0,0,0.18)]">
            No corridors, incidents, or sensors match the active filter.
          </div>
        </div>
      )}
    </div>
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
