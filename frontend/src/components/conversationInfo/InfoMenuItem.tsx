import type React from "react";
import { cn } from "@/lib/utils";

interface InfoMenuItemProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  trailing?: React.ReactNode; // icon nhỏ bên phải, vd mũi tên ">"
  destructive?: boolean; // màu đỏ cho hành động nguy hiểm (xoá bạn, rời nhóm)
}

// 1 dòng trong menu "Thông tin về đoạn chat"
const InfoMenuItem = ({
  icon,
  label,
  onClick,
  trailing,
  destructive,
}: InfoMenuItemProps) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium transition-colors hover:bg-muted",
      destructive && "text-destructive",
    )}
  >
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-muted [&_svg]:size-4",
        destructive && "bg-destructive/10",
      )}
    >
      {icon}
    </span>
    <span className="flex-1 truncate">{label}</span>
    {trailing && (
      <span className="text-muted-foreground [&_svg]:size-4">{trailing}</span>
    )}
  </button>
);

export default InfoMenuItem;
