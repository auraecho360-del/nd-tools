# ND TOOLS Account System Setup

This setup uses the existing Supabase project used by ND CALL, but all new objects are isolated with the `ndtools_` prefix. It does not modify ND CALL tables.

## 1. Create the database objects

1. Open the Supabase project: https://supabase.com/dashboard/project/uphuqwvhnocdjgadwuxt
2. Open **SQL Editor**.
3. Open the repository file `supabase/migrations/20261224_ndtools_accounts.sql`.
4. Copy the complete SQL file into a new SQL query and run it once.
5. Confirm the five `ndtools_` tables exist in Table Editor.

The signup trigger assigns 100 credits to each newly registered account. The Worker reserves 10 credits per image and refunds them if image generation fails.

## 2. Check the Worker secret

The `nd-tools` Cloudflare Worker needs the existing Supabase service-role secret named exactly:

`SUPABASE_SERVICE_ROLE_KEY`

It must be configured as a Worker secret, never in HTML or JavaScript. ND CALL's push endpoint already uses this secret. If it is already configured on the `nd-tools` Worker, do not replace it. The public publishable key is intentionally used by the browser; the service-role key must remain private.

## 3. Enable Email + Password

In Supabase Dashboard → Authentication → Providers → Email:
- Enable Email provider.
- Keep email confirmation enabled if you want verified accounts.
- Set the site's URL to `https://auraecho360-del.github.io/nd-tools/`.
- Add `https://auraecho360-del.github.io/nd-tools/account.html` to the allowed redirect URLs.

## 4. Enable Google Sign In

1. In Supabase Dashboard → Authentication → Providers → Google, enable Google.
2. Create a Google OAuth client in Google Cloud Console.
3. Add the Supabase-provided callback URL to the Google OAuth client's Authorized redirect URIs.
4. Add the Google client ID and client secret to the Supabase Google provider settings.
5. Add `https://auraecho360-del.github.io/nd-tools/account.html` to Supabase's allowed redirect URLs.

Google sign-in will not work until the provider credentials and redirect URLs are configured.

## 5. Grant the site owner admin access

1. Create your own ND TOOLS account at `https://auraecho360-del.github.io/nd-tools/account.html`.
2. In Supabase → Authentication → Users, copy your account's UUID.
3. In SQL Editor, run this query, replacing the placeholder with your own UUID:

```sql
insert into public.ndtools_admins(user_id)
values ('YOUR-ACCOUNT-UUID')
on conflict (user_id) do nothing;
```

Only users listed in `ndtools_admins` can adjust credits through the Admin Controls panel. Never make all users admins.

## 6. Current limits

- New account: 100 personal credits.
- AI Picture Maker: 10 credits per successful generation.
- Failed generation: reserved credits are refunded.
- Global platform safety cap: 1,000 image generations per calendar month (stored in `ndtools_settings`).
- Generation history: each user can see their own history only through the authenticated Worker API.
- Admin credit adjustments are recorded in `ndtools_credit_events`.

The global monthly limit can be changed in Supabase SQL Editor by updating the single settings row:

```sql
update public.ndtools_settings
set monthly_generation_limit = 500
where id = true;
```

Do not put service-role keys, passwords, or private OAuth secrets in GitHub files, browser code, or chat messages.
