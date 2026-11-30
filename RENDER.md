# Persistent storage on Render

Kilo MOVIES uses PostgreSQL for movie records, comments, and newly uploaded poster images in production. The application requires `DATABASE_URL` when `NODE_ENV=production` and creates or updates its tables during startup.

1. In Render, create a PostgreSQL database in the same region as the Kilo MOVIES web service.
2. Copy the database's **Internal Database URL** into the web service's environment variables as `DATABASE_URL`. Do not commit this URL or put it in source control.
3. Keep the database when deploying new versions of the web service. The web service connects to it again on every start; movie records and poster images remain in the database.
4. Confirm the deploy logs show `Connected to persistent PostgreSQL database`.

The app uses the local SQLite database only for non-production development when `DATABASE_URL` is unset. The movies that disappeared before PostgreSQL was configured cannot be recovered by this change; add them again after the persistent database is connected. Back up the PostgreSQL database and retain the database service to protect data from accidental deletion or service-plan lifecycle limits.