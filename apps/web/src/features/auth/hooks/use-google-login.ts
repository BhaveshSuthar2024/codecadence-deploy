"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import { googleLogin } from "../api/auth.api";
import type { GoogleLoginRequest } from "../types/auth.types";

export function useGoogleLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: GoogleLoginRequest) => googleLogin(payload),
    onSuccess: async (response) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.auth.me });
      queryClient.setQueryData(queryKeys.auth.me, { user: response.user });
    },
  });
}
