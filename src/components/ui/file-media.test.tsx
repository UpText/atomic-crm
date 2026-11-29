import { render as renderComponent } from "vitest-browser-react"
import type { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { FileUrlContext, type FileUrlResolver } from "@/lib/file-urls"
import { FileImage, FileLink } from "./file-media"

const pixel =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

let resolver: FileUrlResolver | undefined
const setResolver = (value: FileUrlResolver) => {
  resolver = {
    ...value,
    subscribe: (listener) => {
      window.addEventListener("auth-changed", listener)
      return () => window.removeEventListener("auth-changed", listener)
    },
  }
}
const render = (element: ReactNode) =>
  renderComponent(
    <FileUrlContext.Provider value={resolver}>
      {element}
    </FileUrlContext.Provider>
  )
afterEach(() => {
  resolver = undefined
  vi.restoreAllMocks()
})

it("keeps the anonymous reference out of the DOM while signing", async () => {
  let finish!: (result: { url: string; expiresAt: number }) => void
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => "user-a",
    resolve: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  const screen = await render(<FileImage src="private-file" alt="Attachment" />)
  await expect.element(screen.getByRole("img")).not.toHaveAttribute("src")
  finish({ url: pixel, expiresAt: Date.now() + 300_000 })
  await expect.element(screen.getByRole("img")).toHaveAttribute("src", pixel)
})

it("renews image addresses when returning to an open tab", async () => {
  const resolve = vi
    .fn()
    .mockResolvedValue({ url: pixel, expiresAt: Date.now() + 300_000 })
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => "user-a",
    resolve,
  })
  const screen = await render(<FileImage src="private-file" alt="Attachment" />)
  await expect.element(screen.getByRole("img")).toHaveAttribute("src", pixel)
  window.dispatchEvent(new Event("focus"))
  await expect.poll(() => resolve.mock.calls.length).toBe(2)
})

it("requests a fresh capability on document click and retains the file name", async () => {
  const resolve = vi.fn().mockResolvedValue({
    url: "https://files.example/content?token=valid",
    expiresAt: Date.now() + 300_000,
  })
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => "user-a",
    resolve,
  })
  const replace = vi.fn()
  const tab = { opener: window, location: { replace }, close: vi.fn() }
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
  const screen = await render(
    <FileLink href="private-file" target="_blank">
      Contract.pdf
    </FileLink>
  )
  await expect
    .element(screen.getByRole("link"))
    .toHaveAttribute("href", "https://files.example/content?token=valid")
  await screen.getByRole("link").click()
  expect(resolve).toHaveBeenCalledWith("private-file", true)
  expect(replace).toHaveBeenCalledWith(
    "https://files.example/content?token=valid&filename=Contract.pdf"
  )
  expect(tab.opener).toBeNull()
})

it("never falls back to a public address after authorization fails", async () => {
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => "user-a",
    resolve: async () => {
      throw new Error("Forbidden")
    },
  })
  const screen = await render(<FileImage src="private-file" alt="Attachment" />)
  await expect.element(screen.getByRole("img")).not.toHaveAttribute("src")
})

it("renews an address before expiry while the image remains mounted", async () => {
  const resolve = vi
    .fn()
    .mockResolvedValueOnce({ url: pixel, expiresAt: Date.now() + 2_000 })
    .mockResolvedValue({ url: pixel, expiresAt: Date.now() + 300_000 })
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => "user-a",
    resolve,
  })
  const screen = await render(<FileImage src="private-file" alt="Attachment" />)
  await expect.element(screen.getByRole("img")).toHaveAttribute("src", pixel)
  await expect.poll(() => resolve.mock.calls.length, { timeout: 3000 }).toBe(2)
})

it("removes the old address on logout and never renders an unsigned fallback", async () => {
  let scope = "user-a"
  const resolve = vi
    .fn()
    .mockResolvedValueOnce({ url: pixel, expiresAt: Date.now() + 300_000 })
    .mockRejectedValue(new Error("Authentication required"))
  setResolver({
    matches: (src) => src === "private-file",
    scope: () => scope,
    resolve,
  })
  const screen = await render(<FileImage src="private-file" alt="Attachment" />)
  await expect.element(screen.getByRole("img")).toHaveAttribute("src", pixel)
  scope = "logged-out"
  window.dispatchEvent(new Event("auth-changed"))
  await expect.element(screen.getByRole("img")).not.toHaveAttribute("src")
})

it.each(["Supabase", "FakeRest"])(
  "preserves native images and links outside the SQLWebAPI provider (%s)",
  async () => {
    const fetchMock = vi.spyOn(window, "fetch")
    const open = vi.spyOn(window, "open")
    const onClick = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) =>
      event.preventDefault()
    )
    const screen = await render(
      <>
        <FileImage src={pixel} alt="Original image" referrerPolicy="origin" />
        <FileLink
          href="/original-document.pdf"
          target="_blank"
          download="original.pdf"
          onClick={onClick}
        >
          Original document
        </FileLink>
      </>
    )
    await expect.element(screen.getByRole("img")).toHaveAttribute("src", pixel)
    await expect
      .element(screen.getByRole("img"))
      .toHaveAttribute("referrerpolicy", "origin")
    await expect
      .element(screen.getByRole("link"))
      .toHaveAttribute("href", "/original-document.pdf")
    await expect
      .element(screen.getByRole("link"))
      .not.toHaveAttribute("referrerpolicy")
    await expect
      .element(screen.getByRole("link"))
      .toHaveAttribute("download", "original.pdf")
    await screen.getByRole("link").click()
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  }
)

it("isolates signing to its provider subtree, even with matching URLs in sibling apps", async () => {
  const resolve = vi
    .fn()
    .mockResolvedValue({ url: pixel, expiresAt: Date.now() + 300_000 })
  const sqlResolver: FileUrlResolver = {
    matches: () => true,
    scope: () => "sql-session",
    resolve,
  }
  const screen = await renderComponent(
    <>
      <FileUrlContext.Provider value={sqlResolver}>
        <FileImage src={pixel} alt="SQLWebAPI image" />
      </FileUrlContext.Provider>
      <FileImage src={pixel} alt="Other backend image" />
    </>
  )
  await expect
    .element(screen.getByRole("img", { name: "SQLWebAPI image" }))
    .toHaveAttribute("referrerpolicy", "no-referrer")
  await expect
    .element(screen.getByRole("img", { name: "Other backend image" }))
    .toHaveAttribute("src", pixel)
  await expect
    .element(screen.getByRole("img", { name: "Other backend image" }))
    .not.toHaveAttribute("referrerpolicy")
  expect(resolve).toHaveBeenCalledTimes(1)
})

it.each(["Budget.xlsx", "Letter.pages", "Archive.zip"])(
  "downloads %s without opening a blank tab",
  async (name) => {
    const resolve = vi.fn().mockResolvedValue({
      url: "https://files.example/content?token=valid",
      expiresAt: Date.now() + 300_000,
    })
    setResolver({
      matches: (src) => src === "private-file",
      scope: () => "user-a",
      resolve,
    })
    const open = vi.spyOn(window, "open")
    const downloads: HTMLAnchorElement[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
      function () {
        downloads.push(this)
      }
    )
    const screen = await render(
      <FileLink href="private-file" target="_blank">
        {name}
      </FileLink>
    )
    await expect
      .element(screen.getByRole("link"))
      .toHaveAttribute("href", "https://files.example/content?token=valid")
    await screen.getByRole("link").click()
    await expect.poll(() => downloads.length).toBe(1)
    expect(open).not.toHaveBeenCalled()
    expect(resolve).toHaveBeenCalledWith("private-file", true)
    expect(downloads[0].download).toBe(name)
    expect(downloads[0].target).toBe("_self")
    expect(downloads[0].referrerPolicy).toBe("no-referrer")
    expect(new URL(downloads[0].href).searchParams.get("filename")).toBe(name)
    expect(downloads[0].isConnected).toBe(false)
  }
)
