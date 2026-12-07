"use client"

import "./toast.css"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { Check, Info, Loader2, TriangleAlert, X } from "lucide-react"

// App-wide toast look: white card, colored accent + animated icon badge,
// a progress bar for the time left. All visuals are in app/globals.css
// under .sams-toast; app code calls toast from "@/lib/toast".
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position="top-right"
      closeButton
      gap={10}
      visibleToasts={4}
      className="toaster group"
      icons={{
        success: <Check className="size-[18px]" strokeWidth={3} />,
        info: <Info className="size-[18px]" strokeWidth={2.5} />,
        warning: <TriangleAlert className="size-[18px]" strokeWidth={2.5} />,
        error: <X className="size-[18px]" strokeWidth={3} />,
        loading: <Loader2 className="size-[18px] animate-spin" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "sams-toast",
          icon: "sams-toast-icon",
          content: "sams-toast-content",
          title: "sams-toast-title",
          description: "sams-toast-description",
          closeButton: "sams-toast-close",
          actionButton: "sams-toast-action",
          cancelButton: "sams-toast-cancel",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
