# FoodShare — Smart Food Donation Platform

A complete full-stack web application connecting **Food Donors**, **NGOs**, **Volunteers**, and **Admins** to safely rescue and redistribute surplus food with AI Food Recognition, OpenStreetMap Nearby Food Finder, Expiry Alert Monitoring, HMAC-signed QR Verification, Real-time Bilingual Notifications (English & தமிழ்), and Admin Analytics.

## Project Structure

```
foodshare/
├── database/
│   └── schema.sql          # MySQL 8.0 schema (9 normalized tables, UTF8MB4)
├── backend/                # Node.js + Express.js REST API + SSE + Cron
│   ├── server.js
│   ├── .env.example
│   └── src/
│       ├── config/         # env & MySQL2 pool
│       ├── middleware/     # JWT auth, RBAC, Multer upload, validation
│       ├── routes/         # auth, ai, donations, requests, qr, notifications, admin, stats
│       ├── services/       # AI recognition, QR HMAC, Cloudinary/local storage, expiry monitor, SSE notifications
│       └── utils/          # geo helpers & seedDb.js
└── frontend/               # React 18 + Vite + Tailwind CSS + Leaflet + Recharts + html5-qrcode
    ├── public/images/      # FoodShare Harvest design photography
    └── src/
        ├── components/     # Navbar, FoodMap, QR modals, DonationFormModal, badges, etc.
        ├── context/        # Auth, Language (EN/தமிழ்), Notifications (SSE)
        ├── i18n/           # Complete English & Tamil translations
        └── pages/          # Landing, Auth, NearbyFood, Donor, NGO, Volunteer, Admin, Profile
```

## Database Tables (`database/schema.sql`)
1. `Users`
2. `Donors`
3. `NGOs`
4. `Volunteers`
5. `Food_Donations`
6. `Donation_Requests`
7. `QR_Verifications` (enforces `UNIQUE (donation_id, verification_stage)` to prevent duplicate verification)
8. `Notifications` (bilingual `title_en`/`title_ta` & `message_en`/`message_ta`)
9. `Delivery_Tracking` (full chain-of-custody audit trail)

## Local Setup & Execution

### 1. Configure Backend Environment
```powershell
cd backend
copy .env.example .env
```
Edit `backend/.env` and set your MySQL password (`DB_PASSWORD`).

Optional integrations in `backend/.env`:
- **Cloudinary**: Fill `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (automatically falls back to local `backend/uploads/` storage when blank).
- **AI Food Recognition**: Fill `GEMINI_API_KEY` for live Google Gemini 2.0 Flash vision classification (automatically falls back to FoodShare's built-in smart local analyzer when blank).

### 2. Install Dependencies (already done if run by assistant)
```powershell
cd backend
npm install
cd ../frontend
npm install
```

### 3. Initialize MySQL Database & Seed Demo Data
Make sure MySQL 8.0 is running, then run:
```powershell
cd backend
npm run seed
```
This applies `database/schema.sql` and seeds realistic Chennai food donations, requests, signed QR codes, and bilingual notifications.

### 4. Start Backend & Frontend
Terminal 1 (Backend API — port `5000`):
```powershell
cd backend
npm run dev
```

Terminal 2 (React Frontend — port `5173`):
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

## Demo Login Accounts
All seeded demo accounts use password: **`Password@123`**

| Role | Email | Key Features |
|---|---|---|
| **Donor** | `donor@foodshare.org` | List food with AI recognition, edit/cancel, approve NGO requests, generate/view QR |
| **NGO** | `ngo@foodshare.org` | Browse map, request food, assign volunteers, track QR handover |
| **Volunteer** | `volunteer@foodshare.org` | View assigned pickups, route map, scan QR (`FS-4092` ready for pickup scan, `FS-4101` ready for delivery scan!) |
| **Admin** | `admin@foodshare.org` | Analytics charts, verify NGOs, suspend/activate users, audit log, CSV export |

## Core API Endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/profile`, `PUT /api/auth/password`, `GET /api/auth/volunteers`
- `POST /api/ai/recognize`, `GET /api/ai/categories`
- `GET /api/donations`, `GET /api/donations/mine`, `GET /api/donations/:id`, `POST /api/donations`, `PUT /api/donations/:id`, `PATCH /api/donations/:id/cancel`
- `POST /api/requests`, `GET /api/requests`, `PATCH /api/requests/:id/respond`
- `GET /api/qr/:donationId`, `POST /api/qr/verify`, `PATCH /api/qr/status/:donationId`
- `GET /api/notifications`, `GET /api/notifications/stream` (SSE), `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`
- `GET /api/admin/stats`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/status`, `GET /api/admin/donations`, `GET /api/admin/reports/export`
- `GET /api/stats/public`, `GET /api/health`
