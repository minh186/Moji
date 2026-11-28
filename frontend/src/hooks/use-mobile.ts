import * as React from "react"

// Phải trùng với breakpoint `sm:` của Tailwind (40rem = 640px) mà sidebar.tsx dùng.
// Từ 640px trở lên (kể cả khi chia đôi màn hình): sidebar nằm cạnh khung chat.
// Hẹp hơn 640px (điện thoại): sidebar thành ngăn trượt đè lên khung chat.
// Dùng đúng câu media query mà CSS dùng, để JS và CSS luôn cùng kết luận
// "đang là mobile hay desktop", kể cả khi Windows scale 125%/150% làm
// chiều rộng cửa sổ bị lẻ (vd 767.2px).
const DESKTOP_QUERY = "(min-width: 40rem)"

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY)
    const onChange = () => {
      setIsMobile(!mql.matches)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(!mql.matches)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return !!isMobile
}
