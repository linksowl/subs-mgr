# Personal Subscription Manager

A lightweight, static web app for tracking active and cancelled subscriptions, upcoming charges, and prorated monthly spending.

## Architecture & Security

* **Hosting:** Static HTML, CSS, and vanilla JavaScript hosted over HTTPS via **GitHub Pages**.
* **Database & Auth:** **Supabase** (PostgreSQL) with email/password authentication.
* **Access Control:** **Row Level Security (RLS)** is enabled on the `subscriptions` table so signed-in users can only read, insert, update, and delete rows tied to their own `user_id`.
* **Client Keys:** Only the Supabase **Project URL** and **publishable/anon key** are used in browser code. Never commit a secret/service-role key or personal JSON backups to this repository.

## How to Use

1. **Sign In:** Open the hosted HTTPS URL on desktop or mobile and sign in with your Supabase email and password.
   * *Tip (Mobile):* Use your browser's **Add to Home Screen** option to launch it like a standalone app.
2. **Add a Subscription:** Fill out the **Add Subscription** form with the name, cost, category, billing interval (in months), start date, and next charge date.
   * Check **Auto-renew** or **Free Trial** (with an optional trial end date) to surface reminder flags in the upcoming charges view.
3. **Track Upcoming Charges:** The top dashboard highlights charges due within the next **7 days** and **30 days**, along with free-trial and auto-renew reminders.
4. **Filter & Sort:** The subscription list defaults to **Active** subscriptions. Use the status, category, subcategory, and sort dropdowns to view cancelled items or reorder the list.
5. **Edit, Cancel, or Delete:**
   * **Edit** updates an existing subscription in place.
   * **Cancel Subscription** marks the item as cancelled, sets an end date, turns off auto-renew, and keeps it in your history for analytics.
   * **Delete** permanently removes the record from Supabase.
6. **Review Analytics:** Choose a preset window or custom start/end month range to inspect average monthly spend, category breakdowns, and monthly trends (prorated daily across each subscription's active date span).
7. **Backups (Recommended):** Use **Export** periodically to download a dated `.json` snapshot. Store backup files in a private local folder outside of this GitHub repository. You can restore a snapshot anytime with **Import**.
