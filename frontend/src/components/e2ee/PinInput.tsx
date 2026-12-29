import { Input } from "../ui/input";
import { PIN_LENGTH } from "@/lib/e2ee";

interface PinInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (pin: string) => void;
  autoFocus?: boolean;
}

// Ô nhập mã PIN: chỉ nhận chữ số, tối đa 6 số
const PinInput = ({ id, label, value, onChange, autoFocus }: PinInputProps) => (
  <div className="space-y-1.5">
    <label htmlFor={id} className="text-sm font-medium">
      {label}
    </label>
    <Input
      id={id}
      type="password"
      inputMode="numeric" // điện thoại mở bàn phím số
      // không để trình duyệt gợi ý lưu / tự điền mật khẩu đăng nhập vào đây
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      value={value}
      maxLength={PIN_LENGTH}
      placeholder={"•".repeat(PIN_LENGTH)}
      className="text-center text-lg tracking-[0.5em]"
      onChange={(e) =>
        onChange(e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))
      }
    />
  </div>
);

export default PinInput;
