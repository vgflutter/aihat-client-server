"use client";
import { useLayoutEffect, type ReactNode } from "react";
// Cookies are shared across tabs: bind requests to the project shown in this document.
export default function ProjectBoundary({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
        window.location.href,
      );
      if (url.origin !== window.location.origin) return original(input, init);
      const headers = new Headers(
        input instanceof Request ? input.headers : undefined,
      );
      new Headers(init?.headers).forEach((value, key) =>
        headers.set(key, value),
      );
      headers.set("X-Unmatt-Project", projectId);
      return original(input, { ...init, headers });
    };
    return () => {
      window.fetch = original;
    };
  }, [projectId]);
  return children;
}
