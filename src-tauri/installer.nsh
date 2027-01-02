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

; An update opened by hand asks "Uninstall before installing" and starts on yes. The old version's uninstaller
; then takes away Start with Windows, the reminder task and a pinned icon. So the setup asks one question and
; runs itself again as an update, which leaves all of that alone. The names of the product are not defined yet here.
!define MUI_CUSTOMFUNCTION_GUIINIT UpdateInPlace
Function UpdateInPlace
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vellum" "DisplayVersion"
  ${GetFileVersion} "$EXEPATH" $R2
  ${VersionCompare} "$R2" "$R1" $R3
  ; 1: this one is newer. The same or an older version goes on to the usual pages.
  ${If} $R1 == ""
  ${OrIf} $R3 <> 1
    Return
  ${EndIf}
  MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Vellum $R1 will be updated.$\n$\nYour tasks, notes and settings stay. If Vellum is open, it closes and opens again." IDOK update
  Quit
  update:
  Exec '"$EXEPATH" /UPDATE /P /R'
  Quit
FunctionEnd
