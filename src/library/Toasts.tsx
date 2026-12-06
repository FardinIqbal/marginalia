import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle } from "@ui-sdk/react/toast"
import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide-react"
import "./toasts.css"

export function Toasts() {
  return (
    <ToastRegion className="toasts" side="bottom" align="end">
      {() => (
        <Toast className="toast">
          <CircleCheck className="toast-icon" data-show="success" aria-hidden="true" />
          <CircleAlert className="toast-icon" data-show="error" aria-hidden="true" />
          <LoaderCircle className="toast-icon toast-spin" data-show="loading" aria-hidden="true" />
          <div className="toast-text">
            <ToastTitle className="toast-title" />
            <ToastDescription className="toast-description" />
          </div>
          <ToastAction className="toast-action" />
          <ToastClose className="toast-close" aria-label="Dismiss">
            <X aria-hidden="true" />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}
