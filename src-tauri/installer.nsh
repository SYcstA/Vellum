; The shortcuts take their icon from vellum.exe, and Windows keeps the old
; picture after an update. SHCNE_ASSOCCHANGED makes it draw the icons again.
!macro NSIS_HOOK_POSTINSTALL
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend
