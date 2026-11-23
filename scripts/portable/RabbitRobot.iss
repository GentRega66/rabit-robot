; Rabbit Robot 安装脚本（Inno Setup 6）
; 使用方式：安装 Inno Setup 后，运行 scripts/build-portable.ps1 会自动编译；
; 或手动把本文件与 RabbitRobot 文件夹放在同一目录，右键 Compile。

#define MyAppName "Rabbit Robot"
#define MyAppVersion "0.1.0"
#define MyAppPublisher "GentRega"

[Setup]
AppId={{6D3B9B7A-3F6E-4C1D-9C0E-6A2F0B7E1A42}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\RabbitRobot
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=.
OutputBaseFilename=RabbitRobot-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "RabbitRobot\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Rabbit Robot"; Filename: "{app}\start-hidden.vbs"
Name: "{group}\Stop Rabbit Robot"; Filename: "{app}\stop.cmd"
Name: "{group}\Uninstall Rabbit Robot"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Rabbit Robot"; Filename: "{app}\start-hidden.vbs"; Tasks: desktopicon

[Run]
Filename: "{app}\start-hidden.vbs"; Description: "Start Rabbit Robot"; Flags: postinstall nowait skipifsilent
