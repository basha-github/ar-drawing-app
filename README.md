# Magic Sheets – Animals & Fruits 3D for play schools

Every printed sheet carries its own **magic code** (a small QR code, bottom-left).
When a child shows the colored sheet to the camera, the app reads the code and asks your server:

* **New code** → the picture comes alive. The code is now marked as used in your Neon database.
* **Same code again, same computer, within 10 minutes** → allowed once more (for a blurry first try).
* **Anything else** → refused with a friendly message. This covers photocopies, a code used on another computer, made-up codes, and old sheets without a code.

The app needs the internet to check codes.

```
School laptop ──(code)──▶ Cloudflare Worker (free) ──▶ Neon Postgres (your database)
                           • serves the app and the admin page
                           • keeps your database password secret
```

## What's in this folder

| Path | What it is |
|---|---|
| `public/index.html` | The kids' app that schools open. |
| `public/<secret admin page from ADMIN-ADDRESS.txt>` | **Your** page: make packs of sheets for a school, print them, and see what has been used. |
| `src/` | The small server (Cloudflare Worker) that checks codes against Neon. |
| `wrangler.toml` | Cloudflare settings. |

## Hosting on Vercel (what you're using)

You **don't need Cloudflare** if you host on Vercel. Use one or the other.

1. Replace the files in your Vercel project with this folder, including the new **`api/`** folder and **`vercel.json`**.
   * Push to your GitHub repo, or run `npx vercel --prod` in this folder.
   * **Don't** upload `.dev.vars`. It's already listed in `.gitignore`.
2. In Vercel, open **Project → Settings → Environment Variables** and check these:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | your Neon connection string (you've already added this) |
   | `ADMIN_PASSWORD` | a password you choose (at least 8 characters) |
   | `RESCAN_USES` | optional: `2` (default) or `1` for strictly one use |
   | `RESCAN_MINUTES` | optional: `10` (default) |

   Tick **Production** (and Preview if you use it) for each one.
3. **Redeploy**: Deployments → ⋯ → Redeploy. A change to an environment variable only takes effect after a redeploy.
4. **Check it.** Open `https://<your-app>.vercel.app/<secret admin page from ADMIN-ADDRESS.txt>` and sign in with `ADMIN_PASSWORD`.
   The first sign-in creates the tables in Neon automatically.
   Then make a small test pack, print one sheet, color it and scan it in the app at `https://<your-app>.vercel.app`.

Vercel's free **Hobby** plan is for non-commercial use only. When you start selling to schools, Vercel expects the **Pro** plan.
Cloudflare's free plan allows commercial use, so the Cloudflare setup below is a free alternative.

## Alternative: hosting on Cloudflare (about 10 minutes)

Your Neon database is already connected. Its connection string is in the private file `.dev.vars`.

You need [Node.js](https://nodejs.org) (LTS) and a free Cloudflare account.

1. Unzip this folder on your computer.
2. Run the setup:
   * **Windows:** double-click `setup.bat`.
   * **Mac/Linux:** open a terminal in this folder and run `bash setup.sh`.

   The setup will:
   1. install the tools;
   2. check your Neon database and create the tables (`mc_batches`, `mc_sheets`, `mc_scans`, `mc_login_fails`);
   3. open Cloudflare in your browser so you can sign in;
   4. store the database connection as a Cloudflare **secret** and ask you to choose your **admin password**;
   5. publish the app.

   At the end it prints your web address, for example `https://magic-sheets.<you>.workers.dev`.
3. Open `https://magic-sheets.<you>.workers.dev/<secret admin page from ADMIN-ADDRESS.txt>`, sign in, and make your first pack.
   Print on A4 in colour, at **100% / Actual size**.
4. Give the school the app address: `https://magic-sheets.<you>.workers.dev`.

Useful commands:
* `npm run check-db`: test the database connection at any time.
* `npx wrangler deploy`: publish again after a change.

If you ever reset the Neon password:
1. Update `.dev.vars`.
2. Run `npx wrangler secret put DATABASE_URL` and paste the new connection string.

To use your own domain, add it in Cloudflare under Workers → magic-sheets → Settings → Domains.

**Keep `.dev.vars` private.** It holds your database password. Don't email it or share it with schools.
Schools only ever get the web address. The password never goes into the app.

## Running the business

* **New order:** create a new pack in the admin page, then print it. Every pack gets fresh codes.
* **Packs tab:** shows how many sheets each school has used.
  * **Print again** reprints only the unused sheets.
  * **Switch off** blocks a pack's unused sheets, for example after a non-payment or a lost box. It can be switched back on.
* **Recent scans tab:** shows every scan, including refusals. Many "already used" refusals from one school usually means photocopies are being tried.
* **Stricter rule:** in `wrangler.toml`, set `RESCAN_USES = "1"` so each sheet works exactly once, then run `npx wrangler deploy` again.
* **Download code list (CSV):** in the print view, for your records.

## Deleting entries

In the admin page:

* **Packs → Delete:** permanently removes a pack, all its sheets and their scan records. Those sheets stop working. You type `DELETE` to confirm.
* **Recent scans → Clear scan history:** empties the scan log. Packs and sheets are kept, and used sheets stay used.
* **Switch off:** use this instead of Delete when you might want the pack back later.

You can also delete directly in the Neon console (**SQL Editor**). For example:

```sql
-- see packs
select id, school, created_at from mc_batches order by id;
-- delete pack 7 completely (sheets, their scans, the pack)
delete from mc_scans  where code in (select code from mc_sheets where batch_id = 7);
delete from mc_sheets where batch_id = 7;
delete from mc_batches where id = 7;
-- clear the scan log older than 30 days
delete from mc_scans where at < now() - interval '30 days';
-- start completely fresh (removes EVERYTHING)
truncate mc_scans, mc_sheets, mc_batches, mc_login_fails restart identity;
```

## Good to know

* A photocopy has the same code as the original, so **whichever is scanned first wins**. The other one is refused. Each printed code brings one picture to life.
* The old pages from the earlier apps (without a magic code) are refused by this version.
* The demo button in the app still works without a sheet, so schools can try it out.
* Cloudflare's free plan covers 100,000 requests a day, and Neon's free plan is plenty for code checks.
