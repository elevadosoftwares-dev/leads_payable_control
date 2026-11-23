import { getSession } from "@/lib/auth.functions";

export const sessionQueryKey = ["session"] as const;
export const sessionQuery = { queryKey: sessionQueryKey, queryFn: () => getSession() };
