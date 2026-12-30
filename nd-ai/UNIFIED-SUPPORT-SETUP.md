# ND AI Unified Support Setup

This feature branch adds the first backend layer for one support inbox shared by ND AI Web, Windows EXE and Android APK. WhatsApp Live Agent support remains paused and is not part of this activation.

## 1. Create the database tables

Open the Supabase project used by ND AI, open **SQL Editor**, and run the complete contents of `supabase-support-setup.sql`.

The migration creates:
- `nd_ai_support_conversations` — one conversation per channel/customer identity.
- `nd_ai_support_messages` — customer, AI, system and agent messages.
- `nd_ai_support_admins` — the allow-list for support dashboard access.

The tables have RLS enabled and deny direct access to anon/authenticated clients. Only the Worker service-role key can access them. Do not put that key in website, EXE or APK files.

## 2. Add Worker secrets

In Cloudflare Dashboard → Workers & Pages → `nd-tools2` → Settings → Variables and Secrets, add these as **Secrets**:

- `SUPABASE_URL` — the ND AI Supabase project URL.
- `SUPABASE_ANON_KEY` — the project's public/publishable anon key.
- `SUPABASE_SERVICE_ROLE_KEY` — the private service-role key. Never paste it into chat, GitHub, or client code.

Keep all existing `WHATSAPP_*` secrets and the Workers AI binding.

## 3. Grant support access to multiple admins/agents

Create/sign in to each ND AI account that should manage support. In Supabase → Authentication → Users, copy each account UUID. Run this SQL once per person, replacing the UUID and role. Use `admin` for full support access or `agent` for an agent who can view and reply to conversations:

```sql
insert into public.nd_ai_support_admins (user_id, role)
values ('PASTE_ADMIN_AUTH_USER_UUID_HERE', 'admin')
on conflict (user_id) do update set role = excluded.role;
```

Only accounts listed in `nd_ai_support_admins` can use the admin API. All listed admins and agents share the same inbox and can see/reply to all active Web, EXE and APK conversations. After GitHub Pages is updated, open the dashboard at `https://auraecho360-del.github.io/nd-tools/nd-ai/admin-support.html` and sign in with that account.

## 4. Deploy

The Worker config now includes an hourly cron trigger. Deploy the `nd-ai-unified-support` branch using the existing ND AI deployment workflow / Cloudflare build settings. Do not change the separate root ND TOOLS Worker.

## 5. API routes added

- `POST /api/support/request` — signed-in customer requests a human agent (JSON: `{ "channel": "web|exe|apk", "message": "..." }`).
- `GET /api/support/messages?conversation_id=UUID` — customer reads their own support conversation.
- `GET /api/support/admin/conversations` — admin inbox.
- `GET /api/support/admin/messages?conversation_id=UUID` — admin reads a conversation.
- `POST /api/support/admin/reply` — admin reply (JSON: `{ "conversation_id": "UUID", "message": "..." }`).
- `POST /api/support/admin/close` — admin closes a conversation.

All routes except WhatsApp webhook processing require a valid Supabase access token. Admin routes additionally require an allow-listed admin/agent account.

WhatsApp text messages are recorded in the same support tables when the database secrets are configured. Messages such as “Live Agent” / “Human Agent” / “සජීවී නියෝජිත” create a pending request and receive an acknowledgement. Agent replies are sent back through WhatsApp Cloud API.

## 6. 30-day retention

Each message expires 30 days after it is created. Conversation metadata expires 30 days after its latest activity. The Worker cron deletes expired messages and conversations hourly. This governs ND AI's own Supabase support database only; it cannot erase Meta/WhatsApp copies or backups controlled by those providers.

## 7. Important current limitation

This commit adds the database and API layer. Customer-facing Live Agent controls, the admin inbox UI, push notifications, and sign-in/session wiring for every client still need to be connected and tested before describing the feature as live. The API must not be considered production-ready until the Supabase secrets and admin allow-list are configured and an end-to-end test passes.
