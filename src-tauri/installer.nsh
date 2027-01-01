; The shortcuts take their icon from vellum.exe, and Windows keeps the old
; picture after an update. SHCNE_ASSOCCHANGED makes it draw the icons again.
!macro NSIS_HOOK_POSTINSTALL
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend

; The app makes this task itself, so the installer does not know it. Not on an update: the old
; version is uninstalled then, and the task has to stay.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /TN "Vellum Daily Reminder" /F'
    Pop $0
  ${EndIf}
!macroend
