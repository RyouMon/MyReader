import "@/i18n"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { Sidebar, SidebarProvider, SidebarTrigger } from "../sidebar"

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}))

describe("Sidebar", () => {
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
})
