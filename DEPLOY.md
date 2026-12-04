# Putting Lala Boutique online

The website is a small Node server (`server.js`) with no npm packages.

| Part | Service | What it holds |
|---|---|---|
| Database | **Supabase** (Postgres) | products, orders, shop settings, admin password hash |
| Photos | **Supabase Storage**, bucket `product-photos` | product photos the owner uploads |
| Hosting | **Render** (Web Service) | runs `server.js`, serves the 3D shop |
| Domain | any registrar (GoDaddy, Hostinger, Cloudflare…) | e.g. `lalaboutique.in` |

Create every account with the **shop owner's** email so the shop owns its website.

---

## Quick review link (no database yet)

> **Not Netlify, Vercel static or GitHub Pages.** Those only serve files. They cannot run `server.js`,
> so the products, the WhatsApp number and orders do not work there. Use Render (or any host that runs Node).

Use this to share the site with reviewers before Supabase is set up.

1. Sign in to render.com **with GitHub**, then **New**, then **Web Service**, and pick the `Lala-boutique` repository.
2. Settings:
   - Region: **Singapore**
   - Runtime: **Node**
   - Build command: *(leave empty)*
   - Start command: `node server.js`
   - Instance type: **Free**
3. Under **Environment**, add `ADMIN_PASSWORD` with a password of at least 6 characters.
   Without it, whoever opens `/admin.html` first would choose the admin password.
4. **Create Web Service**, then send the `https://….onrender.com` link to the reviewers.

On the free plan:
- The site sleeps after 15 minutes with no visitors, and the next visit waits about a minute.
- Orders and admin changes are wiped on every restart or redeploy.

When you are ready to go live, add the Supabase keys (section 1) and switch the instance to **Starter**.

---

## 1. Supabase: database and photos

1. Go to supabase.com, sign up, then **New project**.
   - Name: `lala-boutique`
   - Region: **South Asia (Mumbai)**
   - Database password: make a strong one and keep it safe.
2. When the project is ready, open **SQL Editor**, then **New query**.
3. Paste everything from [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
   It creates the tables and the `product-photos` bucket.
4. Open **Project Settings**, then **API**, and copy:
   - **Project URL** → this is `SUPABASE_URL`
   - **service_role** secret key → this is `SUPABASE_SERVICE_ROLE_KEY`

   Keep the service_role key secret. Never paste it into the website's HTML or JS, or into GitHub.

## 2. Copy the current products into Supabase (on this computer)

1. Copy `.env.example` to `.env` and fill in the two values from step 1.
2. Run:
   ```
   node scripts/seed-supabase.js
   ```
   This copies the products, settings and their photos. Add `--with-orders` to also copy the orders.
3. Start the site with `node server.js`. The first line must end with **`data: supabase`**.
   Open http://localhost:5173 and check the products show.

## 3. GitHub

1. Create a **private** repository on github.com, e.g. `lala-boutique`.
2. Upload this folder.

   `.gitignore` already keeps out `.env`, `uploads/` and the local orders, settings and password files.

   Check that `.env` is **not** in the repository.

## 4. Render: hosting

1. Go to render.com, sign up with GitHub, then **New**, then **Web Service**, and pick the repository.
2. Settings:
   - Region: **Singapore**
   - Runtime: **Node**
   - Build command: *(leave empty)*
   - Start command: `node server.js`
   - Instance type: **Starter**. The free one sleeps when nobody visits, so the first customer waits about a minute.
3. Under **Environment**, add:
   - `SUPABASE_URL` = the project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = the service_role key
   - `ADMIN_PASSWORD` = the admin password. Optional, but recommended: it stops anyone else from setting one.
     The password can then be changed only here, not from the admin page.
4. **Create Web Service**. After a few minutes the site is live at `https://<name>.onrender.com`.

## 5. Domain

1. Buy the domain (for example `lalaboutique.in`).
2. In Render, open the service, then **Settings**, then **Custom Domains**, and add `lalaboutique.in` and `www.lalaboutique.in`.
3. Render shows the DNS records to add: an `A` record for the bare domain, and a `CNAME` for `www`.
   Add them in the domain registrar's **DNS** page.
4. Wait for the domain to work. This takes from a few minutes up to a few hours.
   Render then turns on HTTPS (🔒) by itself.

## 6. Before telling customers

1. Open `https://your-domain/admin.html` on a computer and log in with `ADMIN_PASSWORD`.
   If you did not set `ADMIN_PASSWORD`, create the admin password now.
2. In **Settings**, enter the shop's **WhatsApp number** and the saleswomen's names.
3. Delete the sample products. Add the real ones with photos: front, back, pallu, border, and someone wearing it.
4. On a phone, open the site, add something to the bag, **Finish Shopping**, then **Place Order**.
   Check that the WhatsApp message reaches the shop's number.

## Good to know

- **Photo space.** Each photo is resized to about 300 KB before upload, so the free 1 GB holds roughly 400 products with 8 photos each.
- **Supabase free plan.** A project with no activity for 7 days is paused. Daily shop visits keep it awake.
  If it does pause, open the Supabase dashboard and press **Restore**.
- **Admin login.** The admin stays logged in for 12 hours. Each time Render restarts or redeploys the site, the admin has to log in again.
- **Backups.** In Supabase, open **Table Editor**, then `orders`, then **Export to CSV** now and then.
- **Testing on this computer.** Without a `.env` file, the site uses the local files in `data/` and `uploads/` as before.
