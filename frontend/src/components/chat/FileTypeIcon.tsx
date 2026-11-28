import {
  FileArchive,
  FileSpreadsheet,
  FileText,
  Presentation,
} from "lucide-react";
import { getFileExtension } from "@/lib/attachment";

interface FileTypeIconProps {
  fileName: string;
  className?: string;
}

// Icon theo loại tài liệu: Excel, PowerPoint, file nén, còn lại là icon văn bản
const FileTypeIcon = ({ fileName, className }: FileTypeIconProps) => {
  const ext = getFileExtension(fileName);

  if ([".xls", ".xlsx"].includes(ext)) {
    return <FileSpreadsheet className={className} />;
  }
  if ([".ppt", ".pptx"].includes(ext)) {
    return <Presentation className={className} />;
  }
  if ([".zip", ".rar"].includes(ext)) {
    return <FileArchive className={className} />;
  }
  return <FileText className={className} />;
};

export default FileTypeIcon;
