import { act, renderHook } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { useFixedLayoutPanzoom } from "../useFixedLayoutPanzoom"

const panzoom = vi.hoisted(() => ({
  zoom: vi.fn(),
  reset: vi.fn(),
  destroy: vi.fn(),
  resetStyle: vi.fn(),
  setOptions: vi.fn(),
}))
vi.mock("@panzoom/panzoom", () => ({ default: () => panzoom }))

it("steps from the gesture scale, clamps zoom and detaches the previous spread", () => {
  const scroller = document.createElement("div")
  scroller.innerHTML = `<div data-fixed-layout-spread><div data-fixed-layout-panzoom-target></div></div>`
  document.body.append(scroller)
  const target = scroller.querySelector("[data-fixed-layout-panzoom-target]")!
  const onZoomSettled = vi.fn()
  const scrollerRef = { current: scroller }
  const { result, unmount } = renderHook(() =>
    useFixedLayoutPanzoom({
      scrollerRef,
      targetKey: "page-1",
      maxScale: 2,
      onUnzoomedWheel: () => false,
      onZoomSettled,
    }),
  )
  function change(scale: number) {
    act(() => {
      target.dispatchEvent(
        new CustomEvent("panzoomchange", { detail: { scale } }),
      )
    })
  }
  change(1.9)
  expect(result.current.zoomed).toBe(true)
  expect(result.current.scale).toBe(1.9)
  result.current.zoomIn()
  expect(panzoom.zoom).toHaveBeenCalledWith(2, { animate: true })
  expect(onZoomSettled).toHaveBeenLastCalledWith(2)
  change(2)
  result.current.zoomOut()
  expect(onZoomSettled).toHaveBeenLastCalledWith(1.75)
  result.current.resetZoom()
  expect(panzoom.reset).toHaveBeenCalledOnce()
  change(1)
  expect(result.current.zoomed).toBe(false)
  result.current.zoomOut()
  expect(onZoomSettled).toHaveBeenLastCalledWith(1)
  unmount()
  expect(panzoom.destroy).toHaveBeenCalledOnce()
  change(2)
  expect(panzoom.setOptions).toHaveBeenCalledTimes(2)
  scroller.remove()
})
