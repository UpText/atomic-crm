import { createContext, useContext } from "react";

export type ResolvedFileUrl = { url: string; expiresAt: number };
export type FileUrlResolver = {
  matches: (src: string) => boolean;
  scope: () => string;
  resolve: (src: string, force?: boolean) => Promise<ResolvedFileUrl>;
  subscribe?: (listener: () => void) => () => void;
};

/** File handling is opt-in per app tree. Supabase and FakeRest use native URLs. */
export const FileUrlContext = createContext<FileUrlResolver | undefined>(undefined);
export const useFileUrlResolver = () => useContext(FileUrlContext);

export const resolveFileUrl = async (
  src: string,
  resolver?: FileUrlResolver,
  force = false,
) => resolver?.matches(src) ? (await resolver.resolve(src, force)).url : src;
