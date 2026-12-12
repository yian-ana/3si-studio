!macro customInstall
  InitPluginsDir
  File /oname=$PLUGINSDIR\threesi-vc-runtime.ps1 "${PROJECT_DIR}\apps\desktop\install-vc-runtime.ps1"
  DetailPrint "正在检查原生 SKP 导入运行库…"
  ClearErrors
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\threesi-vc-runtime.ps1" -DownloadDirectory "$PLUGINSDIR"' $0
  ${If} ${Errors}
    StrCpy $0 1
  ${EndIf}
  ${If} $0 == 10
    SetRebootFlag true
  ${ElseIf} $0 != 0
    DetailPrint "原生 SKP 导入运行库尚未就绪。"
    MessageBox MB_ICONEXCLAMATION|MB_OK "3SI 已安装。直接导入 SKP 还需要 Microsoft Visual C++ x64 运行库。请联网后重试安装，或从 https://aka.ms/vc14/vc_redist.x64.exe 安装微软官方运行库。" /SD IDOK
  ${EndIf}
!macroend

!macro customUnInstall
  InitPluginsDir
  File /oname=$PLUGINSDIR\threesi-uninstall-dcc.ps1 "${PROJECT_DIR}\apps\desktop\uninstall-dcc-plugins.ps1"
  DetailPrint "正在清理 SketchUp / 3ds Max / Blender 中的 3SI 联动插件…"
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\threesi-uninstall-dcc.ps1"' $0
!macroend
