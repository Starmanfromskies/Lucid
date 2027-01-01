; Preserve a 1.0.7 sign-in entry when the installed executable changes name.
!macro customInstall
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
  ${if} $0 == '"$INSTDIR\Driftcall.exe"'
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}" '"$appExe"'
  ${elseIf} $0 == '"$INSTDIR\Driftcall.exe" --hidden'
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}" '"$appExe" --hidden'
  ${endif}
!macroend

; Preserve launch preferences across upgrades. Only a real uninstall removes the entry.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.driftcall.desktop"
    DeleteRegKey HKCU "Software\Classes\lucid"
  ${endif}
!macroend
