import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { UserPlus } from "lucide-react";
import type { Friend, UserSuggestion } from "@/types/user";
import { useFriendStore } from "@/stores/useFriendStore";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import SearchForm from "@/components/addFriendModal/SearchForm";
import SendFriendRequestForm from "@/components/addFriendModal/SendFriendRequestForm";

export interface IFormValues {
  username: string;
  message: string;
}

const AddFriendModal = () => {
  const [isFound, setIsFound] = useState<boolean | null>(null);
  const [searchUser, setSearchUser] = useState<Friend>();
  const [searchedUsername, setSearchedUsername] = useState("");
  const [suggestions, setSuggestions] = useState<UserSuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const { loading, searchByUsername, suggestUsers, addFriend } =
    useFriendStore();

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm<IFormValues>({
    defaultValues: { username: "", message: "" },
  });

  const usernameValue = watch("username");

  // ─── Gợi ý khi đang gõ (debounce 300ms) ───────────────────────────────────
  // Mỗi lần usernameValue đổi: hẹn giờ 300ms rồi mới gọi API.
  // Nếu người dùng gõ tiếp trước 300ms → cleanup huỷ hẹn giờ cũ
  // → chỉ gọi API khi người dùng ngừng gõ, không gọi theo từng phím.
  useEffect(() => {
    const query = (usernameValue ?? "").trim();

    if (query.length < 2) {
      setSuggestions([]);
      setSuggestLoading(false);
      return;
    }

    // cờ "ignore": nếu kết quả về trễ sau khi người dùng đã gõ chữ khác
    // thì bỏ qua, tránh hiện gợi ý cũ đè lên gợi ý mới
    let ignore = false;
    setSuggestLoading(true);

    const timer = setTimeout(async () => {
      const users = await suggestUsers(query);
      if (!ignore) {
        setSuggestions(users);
        setSuggestLoading(false);
      }
    }, 300);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [usernameValue, suggestUsers]);

  // Bấm vào 1 gợi ý → chuyển thẳng sang bước gửi lời mời (giống như tìm thấy)
  const handleSelectSuggestion = (user: UserSuggestion) => {
    if (user.relation !== "none") return;

    setValue("username", user.username);
    setSearchedUsername(user.username);
    setSearchUser(user);
    setIsFound(true);
  };

  const handleSearch = handleSubmit(async (data) => {
    const username = data.username.trim();
    if (!username) return;

    setIsFound(null);
    setSearchedUsername(username);

    try {
      const foundUser = await searchByUsername(username);
      if (foundUser) {
        setIsFound(true);
        setSearchUser(foundUser);
      } else {
        setIsFound(false);
      }
    } catch (error) {
      console.error(error);
      setIsFound(false);
    }
  });

  const handleSend = handleSubmit(async (data) => {
    if (!searchUser) return;

    try {
      const message = await addFriend(searchUser._id, data.message.trim());
      toast.success(message);

      handleCancel();
    } catch (error) {
      console.error("Lỗi xảy ra khi gửi request từ form", error);
    }
  });

  const handleCancel = () => {
    reset();
    setSearchedUsername("");
    setIsFound(null);
    setSuggestions([]);
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <div className="flex justify-center items-center size-5 rounded-full hover:bg-sidebar-accent cursor-pointer z-10">
          <UserPlus className="size-4" />
          <span className="sr-only">Kết bạn</span>
        </div>
      </DialogTrigger>

      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>Kết Bạn</DialogTitle>
        </DialogHeader>

        {!isFound && (
          <>
            <SearchForm
              register={register}
              errors={errors}
              usernameValue={usernameValue}
              loading={loading}
              isFound={isFound}
              searchedUsername={searchedUsername}
              suggestions={suggestions}
              suggestLoading={suggestLoading}
              onSelectSuggestion={handleSelectSuggestion}
              onSubmit={handleSearch}
              onCancel={handleCancel}
            />
          </>
        )}

        {isFound && (
          <>
            <SendFriendRequestForm
              register={register}
              loading={loading}
              searchedUsername={searchedUsername}
              onSubmit={handleSend}
              onBack={() => setIsFound(null)}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default AddFriendModal;
