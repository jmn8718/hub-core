## admin

This package uses nextjs to deploy the backend responsible to manage the webhooks from strava.

It uses supabase for authentication. You have to create an account and a project on supabase and add a user to authenticate on the dashboard. Only users listed in `API_ALLOWED_EMAILS` and/or `API_ALLOWED_USER_IDS` (comma-separated, same as the api app) can use it; when neither is set every user is rejected.

It uses the _db_ package to read and display the webhooks received.

It uses strava webhooks to configure the webhooks for the application. You need to create an application on your strava account.

It also uses strava oauth to authorize your strava app, so it can send webhooks when there is an update on the account.
