import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import StatusBadge from './StatusBadge';

export default function QRDisplayModal({ donationId, onClose }) {
  const { t, lang } = useLanguage();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await api.get(`/api/qr/${donationId}`);
        if (active) setData(res.data);
      } catch (err) {
        if (active) setError(err.userMessage || 'Unable to load QR code.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [donationId]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="animate-enter w-full max-w-md overflow-hidden rounded-xl border border-light-outline-variant bg-light-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-light-outline-variant/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-success-soft text-success">
              <span className="material-symbols-outlined text-[20px]">qr_code_2</span>
            </span>
            <h2 className="font-title text-title-lg text-light-on-surface">
              {lang === 'ta' ? 'QR சரிபார்ப்பு குறியீடு' : 'QR Handover Code'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="py-12 text-center font-body text-body-md text-light-on-surface-variant">
              Loading QR code...
            </div>
          ) : error ? (
            <div className="rounded-lg bg-light-error-container p-4 text-center font-body text-body-md text-light-on-error-container">
              {error}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="rounded-xl border border-light-outline-variant bg-white p-4 shadow-sm">
                <img
                  src={data.qr_image_data_url}
                  alt={`QR Code for ${data.donation.batch_code}`}
                  className="h-56 w-56 object-contain"
                />
              </div>

              <div className="text-center">
                <p className="font-mono text-title-md text-light-primary">
                  #{data.donation.batch_code}
                </p>
                <h3 className="mt-1 font-title text-title-lg text-light-on-surface">
                  {data.donation.food_name}
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {data.donation.quantity} {data.donation.quantity_unit} · {data.donation.donor_name}
                </p>
                <div className="mt-2 flex items-center justify-center gap-2">
                  <StatusBadge status={data.donation.status} />
                  {data.is_expired && (
                    <span className="rounded-full bg-light-error-container px-2.5 py-0.5 font-label text-label-sm text-light-on-error-container">
                      Expired — Do not distribute
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full rounded-lg bg-light-surface-container-low p-3 text-center">
                <p className="font-label text-label-sm text-light-on-surface-variant">
                  {lang === 'ta' ? 'பாதுகாப்பு குறியீடு (நகலெடுக்க)' : 'Unique Verification Token'}
                </p>
                <p className="mt-1 break-all font-mono text-[12px] text-light-primary">
                  {data.donation.qr_code_value}
                </p>
              </div>

              {/* Scan History */}
              <div className="w-full">
                <p className="mb-2 font-label text-label-sm text-light-on-surface-variant">
                  {lang === 'ta' ? 'சரிபார்ப்பு வரலாறு' : 'Chain-of-Custody Log'}
                </p>
                {data.verifications.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-light-outline-variant p-3 text-center font-body text-body-md text-light-outline">
                    {lang === 'ta' ? 'இன்னும் ஸ்கேன் செய்யப்படவில்லை' : 'Awaiting volunteer pickup scan.'}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.verifications.map((v) => (
                      <li
                        key={v.verification_id}
                        className="flex items-center justify-between rounded-lg bg-success-soft/60 px-3 py-2 text-body-md"
                      >
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-success">
                            verified
                          </span>
                          <span className="font-label text-label-sm capitalize text-light-on-surface">
                            {v.verification_stage} · {v.volunteer_name}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-light-on-surface-variant">
                          {new Date(v.verified_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex w-full gap-2 pt-2">
                <button type="button" onClick={handlePrint} className="foodshare-btn-outline flex-1">
                  <span className="material-symbols-outlined text-[18px]">print</span>
                  <span>{lang === 'ta' ? 'அச்சிடு' : 'Print QR'}</span>
                </button>
                <button type="button" onClick={onClose} className="foodshare-btn-primary flex-1">
                  {t('btn_close')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
