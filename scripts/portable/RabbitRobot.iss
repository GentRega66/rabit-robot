; Rabbit Robot 安装脚本（Inno Setup 6）
; 由 scripts/build-portable.ps1 自动复制到 release 目录并编译；
; 也可手动把本文件与 RabbitRobot 文件夹放在同一目录，用 Inno Setup 打开编译。
; 注意：本文件必须保存为「UTF-8 带 BOM」，否则中文会乱码。

#define MyAppName "Rabbit Robot"
#define MyAppVersion "0.1.0"
#define MyAppPublisher "GentRega"
#define MyAppTitle "Rabbit Robot 小兔机器人"

[Setup]
AppId={{6D3B9B7A-3F6E-4C1D-9C0E-6A2F0B7E1A42}
AppName={#MyAppName}
AppVerName={#MyAppTitle} {#MyAppVersion}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\RabbitRobot
DefaultGroupName={#MyAppTitle}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=.
OutputBaseFilename=RabbitRobot-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=windows11
WizardResizable=no
WizardBackColor=$EFF8FF
WizardBackImageFile=wizard-back.png
WizardImageFile=wizard-large.png
WizardSmallImageFile=wizard-small.png
SetupIconFile=RabbitRobot\RabbitRobot.ico
UninstallDisplayIcon={app}\RabbitRobot.ico
UninstallDisplayName={#MyAppTitle}
; 升级时不要用 RestartManager 去关进程（node.exe 是控制台程序，关不掉会直接中止安装）
CloseApplications=no
RestartApplications=no
; 中文安装界面
ShowLanguageDialog=no

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Default.isl,ChineseSimplified.isl"

[Messages]
WelcomeLabel2=这是「Rabbit Robot · 小兔机器人」的安装向导。%n%n她是一个陪你聊天的 QQ 群机器人，装好后会在后台自动运行，并在浏览器里打开控制台页面。%n%n安装不需要管理员权限，随时可以取消。
FinishedHeadingLabel=安装完成啦
FinishedLabel=Rabbit Robot 已经准备好了。点击「完成」后她会自动在后台启动，浏览器也会打开控制台：http://localhost:7788%n%n想停止时，点控制台右上角的「退出服务」，或双击桌面上的「停止 Rabbit Robot」。
ClickFinish=完成(&F)

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加图标："

[Files]
Source: "RabbitRobot\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\启动 {#MyAppTitle}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\start-hidden.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\RabbitRobot.ico"
Name: "{group}\停止 {#MyAppTitle}"; Filename: "{app}\stop.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\RabbitRobot.ico"
Name: "{group}\卸载 {#MyAppTitle}"; Filename: "{uninstallexe}"; IconFilename: "{app}\RabbitRobot.ico"
Name: "{autodesktop}\Rabbit Robot"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\start-hidden.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\RabbitRobot.ico"; Tasks: desktopicon
Name: "{autodesktop}\停止 Rabbit Robot"; Filename: "{app}\stop.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\RabbitRobot.ico"; Tasks: desktopicon

[Run]
; 必须显式调用 wscript.exe：直接运行 .vbs 会 CreateProcess 失败（code 193）
Filename: "{sys}\wscript.exe"; Parameters: """{app}\start-hidden.vbs"""; WorkingDir: "{app}"; Description: "立即启动 Rabbit Robot（自动打开控制台）"; Flags: postinstall nowait skipifsilent

[Code]
{ 覆盖安装前先停掉正在运行的服务，否则 node.exe 会锁住文件 }
procedure StopRunningApp();
var
  pidFile: String;
  raw: AnsiString;
  pid: String;
  code: Integer;
begin
  pidFile := ExpandConstant('{userappdata}\RabbitRobot\data\rabbit.pid');
  if not FileExists(pidFile) then
    Exit;
  if not LoadStringFromFile(pidFile, raw) then
    Exit;
  pid := Trim(raw);
  if pid = '' then
    Exit;
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/PID ' + pid + ' /F', '', SW_HIDE, ewWaitUntilTerminated, code);
  DeleteFile(pidFile);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
    StopRunningApp();
end;
