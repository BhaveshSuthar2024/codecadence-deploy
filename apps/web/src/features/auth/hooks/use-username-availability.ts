import { useQuery } from "@tanstack/react-query";

import { usernameSchema } from "../schemas/register-schema";
import { checkUsernameAvailability, USERNAME_AVAILABILITY_ENABLED } from "../services/auth-service";
import type { UsernameStatus } from "../types/auth";
import { useDebouncedValue } from "./use-debounced-value";

export function useUsernameAvailability(rawUsername: string): UsernameStatus {
  const parsed = usernameSchema.safeParse(rawUsername);
  const normalized = parsed.success ? parsed.data : "";
  const debounced = useDebouncedValue(normalized, 450);
  const settled = normalized !== "" && normalized === debounced;

  const query = useQuery({
    queryKey: ["username-availability", debounced],
    queryFn: () => checkUsernameAvailability(debounced),
    enabled: USERNAME_AVAILABILITY_ENABLED && settled,
  });

  if (!rawUsername.trim()) return "empty";
  if (!parsed.success) return "invalid";
  if (!USERNAME_AVAILABILITY_ENABLED) return "unchecked";
  if (!settled || query.isFetching) return "checking";
  if (query.isError) return "error";
  if (query.data) return query.data.available ? "available" : "taken";
  return "checking";
}
