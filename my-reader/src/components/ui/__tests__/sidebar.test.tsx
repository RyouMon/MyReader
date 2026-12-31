import "@/i18n"
import { fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  Sidebar,
  SidebarMenuButton,
  SidebarProvider,
  SidebarTrigger,
} from "../sidebar"

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mobileState = vi.hoisted(() => ({
  isMobile: false,
}))

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => mobileState.isMobile,
}))

describe("Sidebar", () => {
  beforeEach(() => {
    mobileState.isMobile = false
    vi.stubGlobal("ResizeObserver", ResizeObserverMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens the overlay sheet without rendering a close button", () => {
    render(
      <SidebarProvider forceCollapsed>
        <SidebarTrigger />
        <Sidebar collapsible="icon">
          <div>Sidebar content</div>
        </Sidebar>
      </SidebarProvider>,
    )

    fireEvent.click(screen.getByRole("button"))

    const sheet = screen.getByRole("dialog")
    expect(sheet).toHaveAttribute("data-mobile", "true")
    expect(within(sheet).getByText("Sidebar content")).toBeVisible()
    expect(within(sheet).queryAllByRole("button")).toHaveLength(0)
  })

  it.each([
    { label: "medium narrow window", isMobile: false },
    { label: "compact narrow window", isMobile: true },
  ])(
    "shows tooltips on the collapsed rail and hides them in the expanded overlay sheet ($label)",
    async ({ isMobile }) => {
      mobileState.isMobile = isMobile
      const user = userEvent.setup()

      render(
        <SidebarProvider open={false} forceCollapsed>
          <SidebarTrigger />
          <Sidebar collapsible="icon">
            <SidebarMenuButton tooltip="全部图书">全部图书</SidebarMenuButton>
          </Sidebar>
        </SidebarProvider>,
      )

      const railButton = screen.getByRole("button", { name: "全部图书" })
      await user.hover(railButton)
      expect(await screen.findByRole("tooltip")).toBeVisible()

      await user.click(screen.getByRole("button", { name: "展开侧边栏" }))

      const sheet = screen.getByRole("dialog")
      const sheetButton = within(sheet).getByRole("button", {
        name: "全部图书",
      })
      await user.hover(sheetButton)

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    },
  )
})
