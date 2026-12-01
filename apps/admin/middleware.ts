import { createMiddlewareClient } from "@supabase/auth-helpers-nextjs";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function middleware(req: NextRequest) {
	const res = NextResponse.next();

	// Protect all routes under /dashboard and /api/subscribe
	if (!req.nextUrl.pathname.startsWith("/login")) {
		const supabase = createMiddlewareClient({ req, res });
		const {
			data: { user },
		} = await supabase.auth.getUser();
		if (!user) {
			return NextResponse.redirect(new URL("/login", req.url));
		}
		if (!isAllowedUser(user)) {
			return NextResponse.json({ error: "Forbidden" }, { status: 403 });
		}
	}

	return res;
}

const parseList = (value: string | undefined) =>
	new Set(
		(value ?? "")
			.split(",")
			.map((entry) => entry.trim().toLowerCase())
			.filter(Boolean),
	);

// Same allow-list as apps/api: admin drives the deployment's provider
// credentials and webhook subscription, so a Supabase login alone is not enough.
// Empty list rejects everyone.
export function isAllowedUser(user: { id: string; email?: string }) {
	const email = user.email?.trim().toLowerCase();
	return (
		parseList(process.env.API_ALLOWED_USER_IDS).has(user.id.toLowerCase()) ||
		(!!email && parseList(process.env.API_ALLOWED_EMAILS).has(email))
	);
}

export const config = {
	matcher: [
		/*
		 * Match all request paths except for the ones starting with:
		 * - api/webhooks (webhooks api)
		 * - _next/static (static files)
		 * - _next/image (image optimization files)
		 * - favicon.ico (favicon file)
		 */
		"/((?!api/webhook|_next/static|_next/image|favicon.ico).*)",
	],
};
