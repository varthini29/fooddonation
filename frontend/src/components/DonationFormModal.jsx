import React, { useState } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatCategory, resolveImageUrl, toLocalInputDateTime } from '../utils/format';
import FoodMap from './FoodMap';

const CATEGORIES = [
  'cooked_meals',
  'bakery',
  'fresh_produce',
  'packaged_food',
  'dairy',
  'beverages',
  'grains_dry',
  'desserts',
  'other',
];

const UNITS = ['meals', 'boxes', 'kg', 'packets', 'liters'];

export default function DonationFormModal({ donation = null, onSaved, onClose }) {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const isEdit = Boolean(donation);

  const now = new Date();
  const defaultExp = new Date(now.getTime() + 4 * 3600 * 1000);

  const [form, setForm] = useState({
    food_name: donation?.food_name || '',
    description: donation?.description || '',
    category: donation?.category || 'cooked_meals',
    dietary_type: donation?.dietary_type || 'veg',
    quantity: donation?.quantity || 20,
    quantity_unit: donation?.quantity_unit || 'meals',
    preparation_time: donation?.preparation_time
      ? toLocalInputDateTime(new Date(donation.preparation_time))
      : toLocalInputDateTime(now),
    expiry_time: donation?.expiry_time
      ? toLocalInputDateTime(new Date(donation.expiry_time))
      : toLocalInputDateTime(defaultExp),
    pickup_address: donation?.pickup_address || user?.donor?.address || '',
    pickup_city: donation?.pickup_city || user?.donor?.city || 'Chennai',
    pickup_latitude: Number(donation?.pickup_latitude || user?.donor?.latitude || 13.0418),
    pickup_longitude: Number(donation?.pickup_longitude || user?.donor?.longitude || 80.2341),
    pickup_notes: donation?.pickup_notes || '',
  });

  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(
    donation?.image_url ? resolveImageUrl(donation.image_url) : ''
  );
  const [uploadedImageUrl, setUploadedImageUrl] = useState(donation?.image_url || '');

  // AI Recognition state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [aiConfirmed, setAiConfirmed] = useState(Boolean(donation?.ai_confirmed));
  const [showMapPicker, setShowMapPicker] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [previewMode, setPreviewMode] = useState(false);
  const [saveAsDraft, setSaveAsDraft] = useState(false);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setUploadedImageUrl('');
    setAiResult(null);
    setAiConfirmed(false);
    // Auto-trigger AI food recognition right after uploading
    runAiRecognition(file);
  };

  const runAiRecognition = async (fileToScan) => {
    const targetFile = fileToScan || imageFile;
    if (!targetFile) return;
    setAiLoading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('image', targetFile);
      if (form.food_name) fd.append('hint', form.food_name);
      const { data } = await api.post('/api/ai/recognize', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setAiResult(data.prediction);
      if (data.image_url) {
        setUploadedImageUrl(data.image_url);
      }
      // Pre-fill suggestions smoothly
      const p = data.prediction;
      if (p) {
        const shelfHrs = Number(p.shelf_life_hours) || 4;
        const prep = new Date(form.preparation_time || Date.now());
        const suggestedExpiry = new Date(prep.getTime() + shelfHrs * 3600 * 1000);
        setForm((prev) => ({
          ...prev,
          category: p.predicted_category || prev.category,
          dietary_type: p.dietary_type || prev.dietary_type,
          food_name: prev.food_name || p.suggested_food_name || '',
          expiry_time: toLocalInputDateTime(suggestedExpiry),
        }));
      }
    } catch (err) {
      setError(err.userMessage || 'AI recognition failed, you can fill details manually.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const prep = new Date(form.preparation_time);
    const exp = new Date(form.expiry_time);
    if (exp <= prep) {
      setError(
        lang === 'ta'
          ? 'காலாவதி நேரம் தயாரித்த நேரத்திற்குப் பிறகு இருக்க வேண்டும்.'
          : 'Expiry time must be after preparation time.'
      );
      return;
    }
    if (!isEdit && exp <= new Date()) {
      setError(
        lang === 'ta'
          ? 'காலாவதியான உணவைப் பதிவு செய்ய முடியாது.'
          : 'Expiry time must be in the future.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
      if (imageFile && !uploadedImageUrl) {
        fd.append('image', imageFile);
      }
      if (uploadedImageUrl) {
        fd.append('existing_image_url', uploadedImageUrl);
      }
      if (aiResult) {
        fd.append('ai_predicted_category', aiResult.predicted_category);
        fd.append('ai_confidence', String(aiResult.confidence));
        fd.append('ai_predicted_label', aiResult.suggested_food_name || aiResult.category_label_en);
        fd.append('ai_confirmed', String(aiConfirmed));
      }
      if (!isEdit && saveAsDraft) {
        fd.append('status', 'draft');
      }

      if (isEdit) {
        await api.put(`/api/donations/${donation.donation_id}`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        await api.post('/api/donations', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.userMessage || 'Could not save donation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="animate-enter max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-light-outline-variant bg-light-surface-container-lowest shadow-xl">
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-light-outline-variant/60 bg-light-surface-container-lowest px-6 py-4">
          <h2 className="font-title text-title-lg text-light-on-surface">
            {isEdit ? t('form_edit_donation') : t('form_new_donation')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {error && (
            <div className="rounded-lg border border-light-error/30 bg-light-error-container p-3 font-body text-body-md text-light-on-error-container">
              {error}
            </div>
          )}

          {/* Image Upload + AI Food Recognition */}
          <div className="rounded-xl border border-light-outline-variant/70 bg-light-surface-container-low/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <span className="flex items-center gap-1.5 font-label text-label-lg text-light-on-surface">
                <span className="material-symbols-outlined text-[18px] text-success">auto_awesome</span>
                {t('form_food_image')}
              </span>
              {imageFile && !aiLoading && (
                <button
                  type="button"
                  onClick={() => runAiRecognition()}
                  className="rounded-full bg-light-primary px-3 py-1 font-label text-label-sm text-white"
                >
                  {t('form_ai_analyze')}
                </button>
              )}
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <label className="flex h-36 w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary sm:w-44 sm:shrink-0">
                {imagePreview ? (
                  <img src={imagePreview} alt="Food preview" className="h-full w-full object-cover" />
                ) : (
                  <div className="px-3 text-center">
                    <span className="material-symbols-outlined text-[32px] text-light-primary">
                      add_a_photo
                    </span>
                    <p className="mt-1 font-label text-label-sm text-light-on-surface-variant">
                      {t('form_upload_hint')}
                    </p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <div className="flex-1">
                {aiLoading ? (
                  <div className="flex items-center gap-2.5 rounded-lg bg-light-surface-container-lowest p-3.5">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-light-primary border-t-transparent" />
                    <span className="font-body text-body-md text-light-primary">
                      {t('form_ai_analyzing')}
                    </span>
                  </div>
                ) : aiResult ? (
                  <div className="space-y-2 rounded-lg border border-success/30 bg-success-soft/50 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-lg text-success">
                        {lang === 'ta' ? aiResult.category_label_ta : aiResult.category_label_en}
                      </span>
                      <span className="rounded-full bg-light-surface-container-lowest px-2.5 py-0.5 font-mono text-[12px] text-light-primary">
                        {aiResult.confidence}% match
                      </span>
                    </div>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {aiResult.safety_note} · Shelf life ~<strong>{aiResult.shelf_life_hours}h</strong>
                    </p>
                    <p className="font-label text-[11px] text-light-outline">
                      Engine: {aiResult.provider} · Advisory aid only (confirm category &amp; expiry manually)
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAiConfirmed(true);
                          setForm((prev) => ({
                            ...prev,
                            category: aiResult.predicted_category,
                          }));
                        }}
                        className={`rounded-full px-3 py-1 font-label text-label-sm ${
                          aiConfirmed
                            ? 'bg-success text-white'
                            : 'border border-success bg-white text-success'
                        }`}
                      >
                        {aiConfirmed ? '✓ Confirmed' : t('form_ai_confirm')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiConfirmed(false)}
                        className="rounded-full border border-light-outline-variant bg-white px-3 py-1 font-label text-label-sm text-light-on-surface-variant"
                      >
                        {t('form_ai_edit')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    {lang === 'ta'
                      ? 'உணவுப் புகைப்படத்தைப் பதிவேற்றவும் — FoodShare AI தானாக உணவு வகையைக் கண்டறிந்து காலாவதி நேரத்தை பரிந்துரைக்கும்.'
                      : 'Upload a meal photo and FoodShare AI will automatically classify the food category, dietary type, and recommended safe shelf-life.'}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Core Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="foodshare-label" htmlFor="food_name">
                {t('form_food_name')} *
              </label>
              <input
                id="food_name"
                required
                type="text"
                value={form.food_name}
                onChange={(e) => setForm({ ...form, food_name: e.target.value })}
                placeholder="e.g., Fresh Vegetable Biryani"
                className="foodshare-input"
              />
            </div>

            <div>
              <label className="foodshare-label" htmlFor="category">
                {t('form_category')} *
              </label>
              <select
                id="category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="foodshare-input"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {formatCategory(c, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="foodshare-label" htmlFor="dietary_type">
                {t('form_dietary')}
              </label>
              <select
                id="dietary_type"
                value={form.dietary_type}
                onChange={(e) => setForm({ ...form, dietary_type: e.target.value })}
                className="foodshare-input"
              >
                <option value="veg">Vegetarian (Veg)</option>
                <option value="vegan">Vegan</option>
                <option value="non_veg">Non-Vegetarian</option>
              </select>
            </div>

            <div>
              <label className="foodshare-label" htmlFor="quantity">
                {t('form_quantity')} *
              </label>
              <input
                id="quantity"
                required
                type="number"
                min="1"
                step="0.5"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="foodshare-input"
              />
            </div>

            <div>
              <label className="foodshare-label" htmlFor="quantity_unit">
                {t('form_unit')} *
              </label>
              <select
                id="quantity_unit"
                value={form.quantity_unit}
                onChange={(e) => setForm({ ...form, quantity_unit: e.target.value })}
                className="foodshare-input"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="foodshare-label" htmlFor="prep_time">
                {t('form_prep_time')} *
              </label>
              <input
                id="prep_time"
                required
                type="datetime-local"
                value={form.preparation_time}
                onChange={(e) => setForm({ ...form, preparation_time: e.target.value })}
                className="foodshare-input"
              />
            </div>

            <div>
              <label className="foodshare-label" htmlFor="expiry_time">
                {t('form_expiry_time')} *
              </label>
              <input
                id="expiry_time"
                required
                type="datetime-local"
                value={form.expiry_time}
                onChange={(e) => setForm({ ...form, expiry_time: e.target.value })}
                className="foodshare-input"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-label text-label-sm text-light-on-surface-variant" htmlFor="pickup_address">
                  {t('form_pickup_address')} *
                </label>
                <button
                  type="button"
                  onClick={() => setShowMapPicker((s) => !s)}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline"
                >
                  <span className="material-symbols-outlined text-[15px]">map</span>
                  {showMapPicker ? 'Hide Map Picker' : 'Pin on Map'}
                </button>
              </div>
              <input
                id="pickup_address"
                required
                type="text"
                value={form.pickup_address}
                onChange={(e) => setForm({ ...form, pickup_address: e.target.value })}
                placeholder="Street, area, landmark, city"
                className="foodshare-input"
              />
            </div>

            {showMapPicker && (
              <div className="sm:col-span-2">
                <p className="mb-2 font-body text-body-md text-light-on-surface-variant">
                  {t('form_pick_on_map')} ({form.pickup_latitude.toFixed(4)},{' '}
                  {form.pickup_longitude.toFixed(4)})
                </p>
                <FoodMap
                  height="240px"
                  center={[form.pickup_latitude, form.pickup_longitude]}
                  zoom={13}
                  pickMode
                  pickedLocation={{ lat: form.pickup_latitude, lng: form.pickup_longitude }}
                  onPickLocation={(lat, lng) =>
                    setForm((prev) => ({ ...prev, pickup_latitude: lat, pickup_longitude: lng }))
                  }
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="foodshare-label" htmlFor="description">
                {t('form_description')}
              </label>
              <textarea
                id="description"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Packaging details, allergens, serving notes..."
                className="foodshare-input"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="foodshare-label" htmlFor="pickup_notes">
                {t('form_pickup_notes')}
              </label>
              <input
                id="pickup_notes"
                type="text"
                value={form.pickup_notes}
                onChange={(e) => setForm({ ...form, pickup_notes: e.target.value })}
                placeholder="Ask for manager at loading bay..."
                className="foodshare-input"
              />
            </div>
          </div>

          {/* Food Responsibility & AI Advisory Notice (SRS §14.5 & FR-AI-05/06) */}
          <div className="rounded-lg border border-warning/30 bg-warning-soft/60 p-3 font-body text-[12px] text-light-on-surface">
            <strong>Food Responsibility Notice:</strong> AI predictions and expiry reminders are
            coordination aids only—not food-safety certification. Please confirm food suitability,
            category, and accurate expiry time before publishing.
          </div>

          {previewMode && (
            <div className="rounded-xl border border-light-primary/40 bg-success-soft/40 p-4 text-body-md">
              <p className="font-label text-label-lg text-light-primary">Pre-Publication Preview</p>
              <p className="mt-1 font-medium text-light-on-surface">
                {form.food_name || 'Untitled'} · {formatCategory(form.category, lang)} ({form.dietary_type})
              </p>
              <p className="text-light-on-surface-variant">
                Quantity: {form.quantity} {form.quantity_unit} · Pickup: {form.pickup_address}
              </p>
              <p className="text-light-on-surface-variant">
                Expires: {form.expiry_time ? new Date(form.expiry_time).toLocaleString() : '—'}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-light-outline-variant/60 pt-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPreviewMode((p) => !p)}
                className="rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-sm text-light-on-surface-variant hover:border-light-primary"
              >
                {previewMode ? 'Hide Preview' : 'Preview'}
              </button>
              {!isEdit && (
                <button
                  type="submit"
                  disabled={submitting}
                  onClick={() => setSaveAsDraft(true)}
                  className="rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-sm text-light-on-surface-variant hover:border-light-primary"
                >
                  Save Draft
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="foodshare-btn-outline">
                {t('btn_cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                onClick={() => setSaveAsDraft(false)}
                className="foodshare-btn-primary"
              >
                {submitting ? 'Saving...' : isEdit ? t('btn_save') : t('form_submit_donation')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
