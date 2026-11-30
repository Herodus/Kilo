# Persistent storage on Render

Kilo MOVIES uses PostgreSQL for movie records and comments. Video and poster files are stored in Supabase Storage; the database stores their public URLs. The application requires `DATABASE_URL` when `NODE_ENV=production` and creates or updates its tables during startup.

1. In Supabase, create a project and a **public** Storage bucket named `kilo-movies`. Public access is required for visitors' browsers to play videos and display posters.
2. Set the Supabase global and bucket file-size limits to allow the videos you intend to upload. The app allows videos up to 3,000 MiB and posters up to 5 MiB; Supabase Free projects limit files to 50 MB, so larger files require a plan that supports a higher limit.
3. In Render, add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=kilo-movies` to the web service environment. Keep the service-role key secret; never expose it in browser code or commit it to source control.
4. In Render, create a PostgreSQL database in the same region as the Kilo MOVIES web service, then set `DATABASE_URL` to its **Internal Database URL**. Do not commit this URL or put it in source control.
5. Keep the database and Supabase project when deploying new versions. The web service reconnects to PostgreSQL on startup, while uploaded video and poster objects remain in Supabase Storage.
6. Confirm the deploy logs show `Connected to persistent PostgreSQL database`.

The app uses the local SQLite database only for non-production development when `DATABASE_URL` is unset. Uploads are staged temporarily on the server and transferred to Supabase using resumable uploads; the temporary files are removed afterward. The movies that disappeared before PostgreSQL and Supabase Storage were configured cannot be recovered by this change; upload them again after both services are connected. Back up the PostgreSQL database and retain both services to protect data from accidental deletion or service-plan lifecycle limits.