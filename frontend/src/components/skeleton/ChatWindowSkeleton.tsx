import { SidebarInset, SidebarTrigger } from "../ui/sidebar";

const ChatWindowSkeleton = () => {
  return (
    <SidebarInset className="flex w-full h-full bg-transparent">
      {/* điện thoại: mất mạng thì chờ lâu, phải có nút này mới mở được đoạn chat khác */}
      <header className="sm:hidden px-4 py-2">
        <SidebarTrigger className="-ml-1 text-foreground" />
      </header>
      <div className="flex bg-primary-foreground rounded-2xl flex-1 items-center justify-center animate-pulse">
        <div className="text-center space-y-4">
          <div className="size-42 mx-auto mb-6 bg-muted rounded-full shadow-inner" />
          <div className="w-96 h-10 bg-muted rounded mx-auto" />
          <div className="w-72 h-8 bg-muted rounded mx-auto" />
        </div>
      </div>
    </SidebarInset>
  );
};

export default ChatWindowSkeleton;
