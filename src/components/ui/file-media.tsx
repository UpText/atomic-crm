import type { ComponentProps } from "react"
import { useFileUrl } from "@/hooks/use-file-url"
import { useFileUrlResolver, resolveFileUrl } from "@/lib/file-urls"
import { toast } from "sonner"

export const FileImage = ({ src, ...props }: ComponentProps<"img">) => {
  const resolver = useFileUrlResolver()
  if (!src || !resolver?.matches(src)) return <img {...props} src={src} />
  return <ResolvedFileImage {...props} src={src} />
}

const ResolvedFileImage = ({ src, ...props }: ComponentProps<"img">) => {
  const resolved = useFileUrl(src)
  return <img {...props} src={resolved} referrerPolicy="no-referrer" />
}

/** Refresh on click too, including after a suspended/background browser tab. */
export const FileLink = (props: ComponentProps<"a">) => {
  const resolver = useFileUrlResolver()
  if (!props.href || !resolver?.matches(props.href)) return <a {...props} />
  return <ResolvedFileLink {...props} />
}

const ResolvedFileLink = ({ href, onClick, ...props }: ComponentProps<"a">) => {
  const resolver = useFileUrlResolver()
  const resolved = useFileUrl(href)
  return (
    <a
      {...props}
      href={resolved}
      referrerPolicy="no-referrer"
      onClick={async (event) => {
        onClick?.(event)
        if (event.defaultPrevented || !href || !resolver?.matches(href)) return
        event.preventDefault()
        const fileName =
          typeof props.download === "string"
            ? props.download
            : props.title || event.currentTarget.textContent?.trim()
        // The API serves Office, Pages and other non-preview formats as
        // attachments. Opening a placeholder tab for them leaves it blank.
        const download =
          (props.download !== undefined && props.download !== false) ||
          (!!fileName &&
            /\.[^.]+$/.test(fileName) &&
            !/\.(pdf|png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(fileName))
        const newTab =
          !download &&
          (props.target === "_blank" ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey)
        // Reserve the tab synchronously so popup blockers allow the async fetch.
        const tab = newTab ? window.open("about:blank", "_blank") : null
        if (tab) tab.opener = null
        try {
          const url = new URL(await resolveFileUrl(href, resolver, true))
          if (fileName) url.searchParams.set("filename", fileName)
          if (download) {
            const link = document.createElement("a")
            link.href = url.toString()
            link.download = fileName || ""
            link.target = "_self"
            link.referrerPolicy = "no-referrer"
            document.body.appendChild(link)
            try {
              link.click()
            } finally {
              link.remove()
            }
          } else if (newTab) {
            if (tab) tab.location.replace(url.toString())
          } else {
            window.location.assign(url.toString())
          }
        } catch {
          tab?.close()
          toast.error("Could not open the file. Please try again.")
        }
      }}
    />
  )
}
