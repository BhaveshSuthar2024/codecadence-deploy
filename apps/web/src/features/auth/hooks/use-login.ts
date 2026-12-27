"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import { login } from "../api/auth.api";
import type { LoginRequest } from "../types/auth.types";

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (credentials: LoginRequest) => login(credentials),
    onSuccess: async (response) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.auth.me });
      queryClient.setQueryData(queryKeys.auth.me, { user: response.user });
    },
  });
}
