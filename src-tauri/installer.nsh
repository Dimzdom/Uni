; Uni registers itself as a browser when it runs; take that back when it's removed.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\Classes\UniHTML"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Uni"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Uni"
  ${EndIf}
!macroend
