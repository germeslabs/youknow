; Windows cannot replace a running program, and the installed Node runs for the app and for each agent client. Ending the
; launcher ends the Node of an agent, and the wallet service ends itself a moment after the app.
!macro YOUKNOW_STOP
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  nsis_tauri_utils::KillProcess "youknow-wallet-agent.exe"
  Pop $0
  Sleep 2000
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro YOUKNOW_STOP
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "This removes the program only. Imported Coinbase credentials stay in the Credential Manager, and Codex and Claude Code keep their entry for YouKnow. To remove them, press Cancel and disconnect the wallet in its window first." /SD IDOK IDOK youknow_remove
    Abort
    youknow_remove:
  ${EndIf}
  !insertmacro YOUKNOW_STOP
!macroend
