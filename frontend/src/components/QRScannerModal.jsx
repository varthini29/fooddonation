import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';

export default function QRScannerModal({ initialCode = '', initialStage = '', onVerified, onClose }) {
  const { lang, t } = useLanguage();
  const [manualCode, setManualCode] = useState(initialCode);
  const [manualReason, setManualReason] = useState('');
  const [stage, setStage] = useState(initialStage || 'pickup');
  const [notes, setNotes] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [usedCamera, setUsedCamera] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type, outcome, text, verification? }
  const scannerRef = useRef(null);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch (_) {
        // Ignore stop errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setCameraError('');
    setFeedback(null);
    try {
      const html5Qr = new Html5Qrcode('foodshare-qr-reader');
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          setManualCode(decodedText);
          setUsedCamera(true);
          stopCamera();
          verifyCode(decodedText, true);
        },
        () => {}
      );
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        lang === 'ta'
          ? 'கேமராவை அணுக முடியவில்லை. கீழே QR குறியீட்டை கைமுறையாக உள்ளிடவும்.'
          : 'Camera unavailable or permission denied. You can paste the QR code or Batch ID below.'
      );
      setCameraActive(false);
    }
  };

  const verifyCode = async (codeToVerify, viaCamera = usedCamera) => {
    const code = (codeToVerify ?? manualCode).trim();
    if (!code) {
      setFeedback({ type: 'error', outcome: 'INVALID', text: 'Please scan or enter a QR code / Batch ID.' });
      return;
    }
    if (!viaCamera && !manualReason.trim()) {
      setFeedback({
        type: 'error',
        outcome: 'INVALID',
        text: 'Manual verification requires an audit reason (e.g., camera unavailable).',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const { data } = await api.post('/api/qr/verify', {
        qr_code: code,
        stage,
        is_manual_override: !viaCamera,
        manual_reason: !viaCamera ? manualReason.trim() : undefined,
        notes: notes.trim() || undefined,
      });
      setFeedback({
        type: 'success',
        outcome: data.outcome || 'VERIFIED',
        text: data.message,
        verification: data.verification,
      });
      if (onVerified) onVerified(data.verification);
    } catch (err) {
      setFeedback({
        type: 'error',
        outcome: err.response?.data?.outcome || 'INVALID',
        text: err.userMessage || 'Verification failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="animate-enter max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-light-outline-variant bg-light-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-light-outline-variant/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-light-secondary">
              <span className="material-symbols-outlined text-[20px]">qr_code_scanner</span>
            </span>
            <h2 className="font-title text-title-lg text-light-on-surface">{t('btn_scan_qr')}</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-full p-1.5 text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* Stage Selector */}
          <div>
            <p className="foodshare-label">
              {lang === 'ta' ? 'சரிபார்ப்பு நிலை' : 'Handover Stage'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStage('pickup')}
                className={`rounded-lg border px-4 py-2.5 font-label text-label-lg transition-colors ${
                  stage === 'pickup'
                    ? 'border-light-primary bg-success-soft text-light-primary'
                    : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant'
                }`}
              >
                1. {lang === 'ta' ? 'உணவு சேகரிப்பு' : 'Donor Pickup'}
              </button>
              <button
                type="button"
                onClick={() => setStage('delivery')}
                className={`rounded-lg border px-4 py-2.5 font-label text-label-lg transition-colors ${
                  stage === 'delivery'
                    ? 'border-light-primary bg-success-soft text-light-primary'
                    : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant'
                }`}
              >
                2. {lang === 'ta' ? 'NGO விநியோகம்' : 'NGO Delivery'}
              </button>
            </div>
          </div>

          {/* Camera Viewport */}
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-low p-3 text-center">
            <div id="foodshare-qr-reader" className="mx-auto max-w-[300px] overflow-hidden rounded-lg" />
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="foodshare-btn-outline mt-2"
              >
                <span className="material-symbols-outlined text-[18px]">photo_camera</span>
                <span>{lang === 'ta' ? 'கேமரா ஸ்கேனரைத் திற' : 'Open Camera Scanner'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="mt-2 rounded-full bg-light-error px-4 py-2 font-label text-label-sm text-white"
              >
                {lang === 'ta' ? 'கேமராவை நிறுத்து' : 'Stop Camera'}
              </button>
            )}
            {cameraError && (
              <p className="mt-2 font-body text-body-md text-light-secondary">{cameraError}</p>
            )}
          </div>

          {/* Manual Fallback */}
          <div>
            <label className="foodshare-label" htmlFor="manual-qr">
              {lang === 'ta'
                ? 'அல்லது QR குறியீடு / Batch ID உள்ளிடவும்'
                : 'Or enter QR Token / Batch Code (e.g., FS-4092)'}
            </label>
            <input
              id="manual-qr"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="FS-4092 or FOODSHARE:FS-4092:..."
              className="foodshare-input font-mono text-mono-md"
            />
          </div>

          <div>
            <label className="foodshare-label" htmlFor="manual-reason">
              {lang === 'ta'
                ? 'கைமுறை சரிபார்ப்பு காரணம் (தணிக்கைப் பதிவு)'
                : 'Manual Verification Audit Reason (required when not using camera)'}
            </label>
            <input
              id="manual-reason"
              type="text"
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="e.g., Camera unavailable on desktop / printed QR faded"
              className="foodshare-input"
            />
          </div>

          <div>
            <label className="foodshare-label" htmlFor="scan-notes">
              {lang === 'ta' ? 'குறிப்புகள் (விருப்பமானது)' : 'Inspection Notes (Optional)'}
            </label>
            <input
              id="scan-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Sealed thermal boxes, temperature OK"
              className="foodshare-input"
            />
          </div>

          {feedback && (
            <div
              className={`rounded-xl border p-4 ${
                feedback.type === 'success'
                  ? 'border-success/30 bg-success-soft text-success'
                  : 'border-light-error/30 bg-light-error-container text-light-on-error-container'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[20px]">
                  {feedback.type === 'success' ? 'verified' : 'gpp_bad'}
                </span>
                <div>
                  {feedback.outcome && (
                    <span className="mb-1 inline-block rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                      {feedback.outcome.replace('_', ' ')}
                    </span>
                  )}
                  <p className="font-label text-label-lg">{feedback.text}</p>
                  {feedback.verification && (
                    <p className="mt-1 font-body text-body-md text-light-on-surface">
                      {feedback.verification.food_name} · {feedback.verification.quantity}{' '}
                      {feedback.verification.quantity_unit} →{' '}
                      <strong className="capitalize">
                        {feedback.verification.new_status.replace('_', ' ')}
                      </strong>
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="foodshare-btn-outline flex-1"
            >
              {t('btn_close')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => verifyCode()}
              className="foodshare-btn-primary flex-1"
            >
              <span className="material-symbols-outlined text-[18px]">verified</span>
              <span>
                {submitting
                  ? lang === 'ta'
                    ? 'சரிபார்க்கிறது...'
                    : 'Verifying...'
                  : lang === 'ta'
                  ? 'சரிபார்த்து புதுப்பி'
                  : 'Verify & Update'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
