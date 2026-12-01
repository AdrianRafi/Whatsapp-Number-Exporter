<img width="1748" height="728" alt="image" src="https://github.com/user-attachments/assets/8b279ab4-4859-4c64-81c5-a91a8a564ace" />
<img width="1748" height="728" alt="lead_exporter_1748x728" src="https://github.com/user-attachments/assets/c8509f58-343d-484b-837a-bd6438f3bf89" />




# Lead Exporter for WhatsApp Web

A Chrome extension that exports leads (phone numbers) from WhatsApp Web to Excel/CSV, plus an admin panel for selling and managing licenses.

It was built mainly to pull Facebook Click-to-WhatsApp campaign leads by date. Lead data never leaves the customer's browser. The server only receives the license key, a random device ID, the extension version and the user's own WhatsApp number (with their consent).

> Written in October 2026 for version **2.1.0**. Supabase and Chrome menu names may change over time. If you can't find an option, look for a similarly named menu or check their documentation.

---

## Contents

1. [What's included](#1-whats-included)
2. [Folders and files](#2-folders-and-files)
3. [Setup from scratch](#3-setup-from-scratch)
4. [Database structure](#4-database-structure)
5. [When WhatsApp changes](#5-when-whatsapp-changes)
6. [Troubleshooting](#6-troubleshooting)
7. [Known limitations](#7-known-limitations)
8. [Security and backups](#8-security-and-backups)
9. [Version history](#9-version-history)

---

## 1. What's included

### Extension (for customers, English UI)

| Tab | What it does |
|---|---|
| **Leads** | Export leads by first-message date. Filters for Country, Label, Replies (Never replied / Awaiting reply) and Contacts (Saved / Unsaved). Only new leads, Excel/CSV, column picker. Remembers the last settings. |
| **Groups** | Export members of one or more groups, with an option to remove duplicates. |
| **Audience** | CSV in Facebook's customer list format (`phone, fn, ln, country`). |
| **Chart** | Leads per day, busiest hours, week and month comparison, PNG download. |
| **Premium ♛** | License activation, plans, buy button, diagnostics for support. |

On first open, the extension shows a consent screen ("Before you start"). The user's own number is sent to the server only after they click **Agree and continue**.

### Admin panel (for you, Bengali UI)

- **লাইসেন্স (Licenses):** create licenses, copy the customer message, change the device limit, reset devices, block/unblock, delete
- **ইউজার (Users):** who uses the extension (WhatsApp number, Paid/Free, version, last used), CSV download
- **সেটিংস (Settings), live without a Web Store review:**
  - Free export limit and buy link
  - Which tabs are Premium-only
  - Notice shown to all users
  - Update message
  - Plans

---

## 2. Folders and files

```
lead-exporter/
├── README.md               ← this file
├── extension/              ← the Chrome extension (zip this folder's contents for the Web Store)
│   ├── manifest.json       ← name, version, permissions
│   ├── config.js           ← ⚙️ Supabase URL and key go here
│   ├── popup.html          ← popup layout (CSS included)
│   ├── popup.js            ← logic for all five tabs
│   ├── content.js          ← reads WhatsApp Web's data (the most fragile file, see section 5)
│   ├── lib.js              ← license, live settings, user registration, CSV
│   ├── countries.js        ← calling code to country name
│   ├── xlsx-writer.js      ← builds Excel files (no external library)
│   └── icons/              ← 16, 48 and 128 px icons
├── admin-panel/
│   └── index.html          ← the whole admin panel in one file
└── supabase/
    ├── setup-full.sql      ← run only this on a new project
    └── update-v3.sql       ← only for upgrading an old v2 database (not needed on a new project)
```

There is no build step. The extension is plain HTML/JS and loads into Chrome as it is.

---

## 3. Setup from scratch

Takes about 20–30 minutes. Follow the steps in order.

### Step 1: Supabase project

1. Log in at [supabase.com](https://supabase.com) and create a **New project**. The free plan is enough.
2. Region: **Singapore** or **Mumbai** (closest to Bangladesh, faster).
3. Save the database password somewhere safe. This project rarely needs it, but losing it is a hassle.

### Step 2: Create the database

1. Left menu → **SQL Editor** → **+** (New query)
2. Open `supabase/setup-full.sql` in a text editor, copy all of it, paste it in, and click **Run**.
3. `Success` at the bottom means it worked.

Running the file twice is safe. It does not delete existing data.

### Step 3: Admin user

1. **Authentication → Users → Add user → Create new user**
2. Enter an email and password, and make sure **Auto Confirm User** is on.
3. Open a new query in the SQL Editor and run this (change the email):

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'you@email.com';
```

4. **Authentication → Sign In / Providers** → turn **off** "Allow new users to sign up". Nobody can become an admin even if it stays on, but turning it off is safer.

> ⚠️ The Google account you use to log in to the Supabase dashboard is **not** the same as the admin panel user. You must create the admin user separately in step 3.

### Step 4: Get the URL and key

- **Project URL:** left menu → Data API (or the green **Connect** button at the top). It looks like `https://xxxxxxxx.supabase.co`.
  Take only up to `.supabase.co`. It must not end with `/rest/v1/`.
- **Publishable key:** Project Settings → API Keys → Publishable key (starts with `sb_publishable_`). Older projects call this the **anon public** key.
  Always use the **copy icon** next to it. Selecting the text by hand often copies only part of the key.

> ⛔ Never put the **secret** or **service_role** key in the extension, the admin panel or GitHub. That key gives full control of the database.

### Step 5: Configure the extension

Open `extension/config.js` and fill in:

```js
const CONFIG = {
  SUPABASE_URL: "https://xxxxxxxx.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_xxxxxxxx",

  // Fallback values. The real values come from the admin panel settings.
  BUY_LINK: "https://wa.me/8801XXXXXXXXX",
  FREE_EXPORT_LIMIT: 50,
};
```

### Step 6: Test the extension on your computer

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension` folder.
4. Open web.whatsapp.com, log in, and let your chats load.
5. Click the extension icon → **Agree and continue**.

After changing any code, click the extension's **reload (↻)** button in `chrome://extensions`, then refresh the WhatsApp tab.

### Step 7: Run the admin panel

`admin-panel/index.html` can be opened in any of these ways:

- **Easiest:** drag the `admin-panel` folder onto [app.netlify.com/drop](https://app.netlify.com/drop) to get a link. With a free Netlify account, the link stays permanent.
- Upload it to your own hosting.
- Or open the file directly in a browser on your computer.

On first open it asks for the Project URL and Publishable key from step 4. Then log in with the email and password from step 3.

These are saved only in that browser, not inside the file. On a new computer or browser you'll need to enter them again.

### Step 8: First settings

Admin panel → **সেটিংস (Settings)**:
- Free export limit (for example 50) and buy link (your WhatsApp, for example `https://wa.me/8801XXXXXXXXX`)
- Plans and prices
- Latest version: the version in `manifest.json`

Click **সেটিংস সেভ করো (Save settings)**.

### Step 9: Test the whole flow once

- [ ] Create a license for yourself in the panel
- [ ] Activate it in the extension's **Premium ♛** tab
- [ ] Check that devices change from **0/1** to **1/1** in the panel
- [ ] Check that your number shows as Paid on the **ইউজার (Users)** page
- [ ] Add a notice in the panel and check that it appears in the extension
- [ ] Export once each from Leads, Groups, Audience and Chart

---

## 4. Database structure

| Table | What it stores |
|---|---|
| `licenses` | License key, customer name/phone, plan, `max_devices`, `status` (active/blocked), `payment_ref` (bKash/Nagad TrxID), note |
| `activations` | Which license is active on which device (`device_id`, `device_label`, `last_seen`) |
| `admins` | Which Supabase users are admins |
| `app_settings` | Live settings, a single row (`id = 1`) holding JSON |
| `installs` | Who uses the extension: `device_id`, `wa_number`, version, first and last use |

| Function | Called by | What it does |
|---|---|---|
| `activate_license(key, device, label)` | Extension | Checks the key and device limit, then activates |
| `deactivate_license(key, device)` | Extension | Removes the license from this device |
| `get_app_settings()` | Extension | Reads the live settings |
| `register_install(device, number, version, label)` | Extension | Adds or updates the user in the user list |
| `is_admin()` | Database | Admin check used by Row Level Security |
| `gen_license_key()` | Database | Generates a new random key |

Customers can only call these functions. They can't read or write any table directly, because Row Level Security (RLS) blocks it. Licenses are re-checked every 24 hours. Without internet, a license keeps working for 7 days after the last successful check.

License keys look like `XXXX-XXXX-XXXX-XXXX` and never use O, 0, I or 1, so customers can't misread them.

**Useful SQL:**

```sql
-- Add another admin (create the user in Authentication first)
insert into public.admins (user_id) select id from auth.users where email = 'new@email.com';

-- Reset a forgotten admin password
-- (run in a new query, don't save it, delete the query afterwards)
update auth.users
set encrypted_password = extensions.crypt('NewPassword', extensions.gen_salt('bf')),
    email_confirmed_at = coalesce(email_confirmed_at, now())
where email = 'you@email.com';

-- List all licenses
select license_key, customer_name, plan, status, created_at from public.licenses order by created_at desc;
```

---

## 5. When WhatsApp changes

This is the biggest risk in the project. The extension reads WhatsApp Web's **internal local database**. WhatsApp changes it without notice, so one day you may suddenly see "0 leads" or an error.

**What is read and from where (`content.js`):**
- IndexedDB database: `model-storage`
  - `message` store: each message's `id` (for example `false_8801XXXX@c.us_ABC123`, where the leading `true`/`false` means "sent by me") and `t` (time, in seconds)
  - `contact` store: `name` (saved name), `pushname` / `verifiedName` (the name the person set), and the real number behind hidden `@lid` IDs
  - `chat` store: chat names and `labels`
  - Stores with `label` in the name: WhatsApp Business labels
  - Stores with `group` or `participant` in the name: group members
- Own number: the `last-wid-md` key in the page's localStorage

**How to fix it:**
1. Extension → **Premium** tab → **Copy diagnostics for support** at the bottom. It shows only store and field names, never numbers or messages.
2. Compare with the names above: has a store been renamed? Has the `id` format changed? Is the `t` field still there?
3. Fix the matching function in `content.js`:
   - `messageRemote()`: gets the chat and "sent by me" from a message
   - `timeMs()`: the time field
   - `savedName()` / `publicName()` / `isSaved()`: names
   - `collectLidPairs()`: hidden numbers
   - `participantsOf()`: group members
   - `myNumber()`: the user's own number
4. Bump the version in `manifest.json` and publish the update. If needed, add a notice in the admin panel: "We're fixing an issue caused by a WhatsApp update."

To look yourself: on web.whatsapp.com press F12 → **Application** tab → **IndexedDB** → `model-storage`.

---

## 6. Troubleshooting

| Problem | Cause and fix |
|---|---|
| Panel says "ইমেইল বা পাসওয়ার্ড ভুল" (wrong email or password) | Check that the user exists in Authentication → Users and is confirmed. If you forgot the password, reset it with the SQL in section 4. |
| "Invalid path specified in request URL" | The Project URL ends with `/rest/v1/` or something extra. Use only `https://xxxx.supabase.co`. |
| Panel says "API key ভুল" (wrong API key) | The key was only partly copied. Copy it again with the copy icon. |
| Panel says "এই ইউজার অ্যাডমিন না" (this user is not an admin) | Run the SQL from step 3 to add the user to `admins`. The email must match exactly. |
| SQL error "duplicate key … admins_pkey" | This user is already an admin. Nothing to do. |
| Settings say "টেবিল পাওয়া যায়নি" (table not found) | `setup-full.sql` hasn't been run, or an old database is missing `update-v3.sql`. |
| Extension: "Couldn't connect to the WhatsApp tab" | Refresh the WhatsApp tab. This happens when the tab was open before the extension was installed. |
| Extension: "isn't set up correctly" (`not_configured`) | The customer's copy still has the placeholder `config.js`. Send them a zip built from the `extension` folder with your real URL and key. |
| Extension: "rejected this copy" (`HTTP 401/403/404`) | Wrong key in `config.js`, or `setup-full.sql` hasn't been run. |
| Extension: "Couldn't connect" (`network`) | The customer's internet, ISP/DNS, VPN or antivirus blocks `supabase.co`. Ask them to open `https://<project>.supabase.co/rest/v1/` in Chrome, or try a mobile hotspot. |
| Extension: "took too long" (`timeout`) | Very slow internet. Activation waits 20 seconds. |
| Extension: "having a problem right now" (`HTTP 5xx`) | The Supabase project is down or paused (see section 8). |
| Suddenly 0 leads | WhatsApp changed its internal structure. See section 5. |
| Excel shows numbers as `8.80133E+12` | Excel only displays them shortened; the CSV is fine. **Don't save it from Excel**, or the numbers really will be damaged. Upload the file to Meta directly. |
| Groups tab is empty | Open the groups once in WhatsApp Web, then click **Connected** at the top of the extension to rescan. |
| Nobody on the Users page | The user hasn't clicked **Agree** in the extension, or the `installs` table is missing. |

---

## 7. Known limitations

- **Old history:** WhatsApp Web doesn't load the full history from the phone, usually only a few months. The "first message date" for very old leads may be wrong.
- **Hidden numbers:** WhatsApp hides some numbers itself (`@lid`). These appear as "Hidden by WhatsApp".
- **Greeting messages:** WhatsApp Business auto greeting/away messages count as replies, so "Never replied" may show fewer leads.
- **Group members:** groups never opened in WhatsApp Web may have no member list.
- **Labels:** only exist in WhatsApp Business. Their store names are detected by guessing, so they are likely to break first when WhatsApp changes.
- **Free limit:** enforced inside the browser. Someone who can code could edit the extension to bypass it. This is true of every extension and isn't a problem for normal customers.
- **WhatsApp's rules:** WhatsApp dislikes automation tools. The extension only reads and never sends anything, so the risk is low but not zero. Customers should use it at their own risk.

---

## 8. Security and backups

**GitHub:**
- Keep the repository **private**.
- The publishable key being public is fine. It is designed to live in the browser, and RLS protects the data.
- **Never commit the secret/service_role key, admin password or database password.**
- Don't save SQL Editor queries that contain a password. If you did, delete them.

**Supabase free plan:**
- A free project with no activity for a long time can be **paused**. License checks then stop working, and after the 7-day offline period customers' extensions fall back to the free version.
- A paused project shows a **Restore** button in the dashboard. With regular customers this usually doesn't happen, but check the dashboard now and then.
- Consider the Pro plan once sales grow.

**Backups (once a month):**
- Supabase → **Table Editor** → `licenses` → Export → CSV. Do the same for `installs`.
- Or download the CSV from the admin panel's Users page.

---

## 9. Version history

| Version | What's new |
|---|---|
| 1.0 | Export leads by date (Excel) |
| 1.1 | License system, admin panel, free export limit |
| 2.0 | Five tabs (Leads, Groups, Audience, Chart, Premium), full English UI, Country/Label/Replies/Contacts filters, live settings, notice, update message, plans |
| 2.1 | User list (WhatsApp number, Paid/Free), first-run consent screen, redesigned admin panel |
| 2.1.1 | Fixed the publishable key in `config.js`, longer activation timeout with one retry, clear activation error messages with error codes |
