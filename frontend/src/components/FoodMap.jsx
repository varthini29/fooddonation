import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import ExpiryBadge from './ExpiryBadge';
import { formatCategory } from '../utils/format';
import { useLanguage } from '../context/LanguageContext';

// Custom crisp pin icons (avoids broken default Leaflet marker PNGs under Vite!)
function createPinIcon(color = '#006030', label = 'restaurant') {
  return L.divIcon({
    className: 'foodshare-map-pin',
    html: `<div style="
      width: 34px; height: 34px; border-radius: 50% 50% 50% 0;
      background: ${color}; border: 2.5px solid #ffffff;
      transform: rotate(-45deg);
      box-shadow: 0 4px 12px rgba(0,0,0,0.22);
      display: flex; align-items: center; justify-content: center;">
        <span class="material-symbols-outlined" style="transform: rotate(45deg); color: #fff; font-size: 16px;">${label}</span>
      </div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
    popupAnchor: [0, -32],
  });
}

const userIcon = L.divIcon({
  className: 'foodshare-user-pin',
  html: `<div style="width:16px;height:16px;border-radius:50%;background:#1d4ed8;border:3px solid #fff;box-shadow:0 0 0 6px rgba(29,78,216,0.22);"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

function RecenterMap({ center, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (center && center[0] && center[1]) {
      map.setView(center, zoom || map.getZoom(), { animate: true });
    }
  }, [center?.[0], center?.[1]]);
  return null;
}

function PickerHandler({ onPick }) {
  useMapEvents({
    click(e) {
      if (onPick) onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

export default function FoodMap({
  donations = [],
  center = [13.05, 80.24],
  zoom = 12,
  userLocation = null,
  height = '440px',
  onSelectDonation,
  pickMode = false,
  pickedLocation = null,
  onPickLocation,
  ngoPin = null,
}) {
  const { lang, t } = useLanguage();

  return (
    <div className="overflow-hidden rounded-xl border border-light-outline-variant/70 bg-light-surface-container-low shadow-sm" style={{ height }}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <RecenterMap center={center} zoom={zoom} />

        {pickMode && <PickerHandler onPick={onPickLocation} />}

        {userLocation && (
          <Marker position={[userLocation.lat, userLocation.lng]} icon={userIcon}>
            <Popup>
              <span className="font-label text-label-sm">
                {lang === 'ta' ? 'உங்கள் இருப்பிடம்' : 'Your Location'}
              </span>
            </Popup>
          </Marker>
        )}

        {pickMode && pickedLocation && (
          <Marker
            position={[pickedLocation.lat, pickedLocation.lng]}
            icon={createPinIcon('#006030', 'location_on')}
          >
            <Popup>
              <span className="font-label text-label-sm">
                {pickedLocation.lat.toFixed(4)}, {pickedLocation.lng.toFixed(4)}
              </span>
            </Popup>
          </Marker>
        )}

        {ngoPin && (
          <Marker position={[ngoPin.lat, ngoPin.lng]} icon={createPinIcon('#1d4ed8', 'diversity_1')}>
            <Popup>
              <div className="min-w-[160px]">
                <p className="font-title text-title-md text-light-on-surface">{ngoPin.name}</p>
                <p className="font-body text-body-md text-light-on-surface-variant">{ngoPin.address}</p>
              </div>
            </Popup>
          </Marker>
        )}

        {!pickMode &&
          donations.map((d) => {
            const isExpired = d.status === 'expired' || d.expiry_info?.is_expired;
            const urgency = d.expiry_info?.urgency;
            const pinColor = isExpired
              ? '#BA1A1A'
              : urgency === 'critical'
              ? '#B45309'
              : urgency === 'soon'
              ? '#EA6B19'
              : '#006030';
            const iconName = isExpired ? 'block' : d.category === 'bakery' ? 'bakery_dining' : d.category === 'fresh_produce' ? 'eco' : 'restaurant';

            return (
              <Marker
                key={d.donation_id}
                position={[Number(d.pickup_latitude), Number(d.pickup_longitude)]}
                icon={createPinIcon(pinColor, iconName)}
              >
                <Popup>
                  <div className="flex min-w-[220px] flex-col gap-2 py-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-light-primary">
                        #{d.batch_code}
                      </span>
                      <span className="rounded-full bg-light-surface-container-low px-2 py-0.5 text-[11px] text-light-on-surface-variant">
                        {formatCategory(d.category, lang)}
                      </span>
                    </div>
                    <p className="text-[15px] font-semibold leading-snug text-light-on-surface">
                      {d.food_name}
                    </p>
                    <p className="text-[12px] text-light-on-surface-variant">
                      {d.donor_name} · {d.quantity} {d.quantity_unit} (~{d.estimated_meals} meals)
                    </p>
                    <ExpiryBadge expiryTime={d.expiry_time} status={d.status} />
                    {onSelectDonation && !isExpired && (
                      <button
                        type="button"
                        onClick={() => onSelectDonation(d)}
                        className="mt-1 w-full rounded-full bg-light-primary px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-light-primary-container"
                      >
                        {t('btn_claim')}
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            );
          })}
      </MapContainer>
    </div>
  );
}
