; 默认安装位置：
;   有 D 盘就装 D:\AgentHub（符合本机习惯）
;   没有 D 盘则装到 %LOCALAPPDATA%\Programs\AgentHub，不要让安装直接失败
!macro preInit
  SetRegView 64
  IfFileExists "D:\*.*" 0 ahubNoD
    WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\AgentHub"
    Goto ahubPreInitDone
  ahubNoD:
    WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\AgentHub"
  ahubPreInitDone:
!macroend