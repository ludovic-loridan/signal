#import <Cocoa/Cocoa.h>
#import <QuickLookUI/QuickLookUI.h>
#import <AVFAudio/AVFAudio.h>
#import <math.h>

@interface MIDIPreviewController : NSViewController <QLPreviewingController>
@property(nonatomic, strong) AVMIDIPlayer *player;
@property(nonatomic, strong) NSTextField *filename;
@property(nonatomic, strong) NSTextField *status;
@property(nonatomic, strong) NSTextField *clock;
@property(nonatomic, strong) NSButton *playButton;
@property(nonatomic, strong) NSSlider *progress;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic) NSUInteger loadID;
@property(nonatomic) NSUInteger playID;
@property(nonatomic) BOOL visible;
@property(nonatomic) BOOL shouldAutoplay;
@end

@implementation MIDIPreviewController
- (void)loadView {
    self.view = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 480, 176)];
    self.preferredContentSize = NSMakeSize(480, 176);
    self.filename = [NSTextField labelWithString:@"MIDI"];
    self.filename.font = [NSFont systemFontOfSize:17 weight:NSFontWeightSemibold];
    self.filename.lineBreakMode = NSLineBreakByTruncatingMiddle;
    self.status = [NSTextField labelWithString:@"Loading MIDI…"];
    self.status.textColor = NSColor.secondaryLabelColor;
    self.playButton = [NSButton buttonWithTitle:@"Play" target:self action:@selector(togglePlayback:)];
    self.playButton.bezelStyle = NSBezelStyleRounded;
    self.playButton.enabled = NO;
    self.progress = [NSSlider sliderWithValue:0 minValue:0 maxValue:1 target:self action:@selector(seek:)];
    self.progress.continuous = YES;
    self.progress.enabled = NO;
    self.progress.accessibilityLabel = @"Playback position";
    self.clock = [NSTextField labelWithString:@"0:00 / 0:00"];
    self.clock.font = [NSFont monospacedDigitSystemFontOfSize:12 weight:NSFontWeightRegular];
    self.clock.textColor = NSColor.secondaryLabelColor;
    NSStackView *controls = [NSStackView stackViewWithViews:@[self.playButton, self.progress, self.clock]];
    controls.orientation = NSUserInterfaceLayoutOrientationHorizontal;
    controls.alignment = NSLayoutAttributeCenterY;
    controls.spacing = 12;
    [self.playButton setContentHuggingPriority:750 forOrientation:NSLayoutConstraintOrientationHorizontal];
    [self.clock setContentCompressionResistancePriority:750 forOrientation:NSLayoutConstraintOrientationHorizontal];
    [self.progress setContentHuggingPriority:100 forOrientation:NSLayoutConstraintOrientationHorizontal];
    NSStackView *layout = [NSStackView stackViewWithViews:@[self.filename, self.status, controls]];
    layout.orientation = NSUserInterfaceLayoutOrientationVertical;
    layout.alignment = NSLayoutAttributeLeading;
    layout.spacing = 12;
    layout.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:layout];
    [NSLayoutConstraint activateConstraints:@[
        [layout.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:24],
        [layout.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-24],
        [layout.centerYAnchor constraintEqualToAnchor:self.view.centerYAnchor],
        [controls.widthAnchor constraintEqualToAnchor:layout.widthAnchor],
        [self.filename.widthAnchor constraintLessThanOrEqualToAnchor:layout.widthAnchor]
    ]];
}
- (NSString *)timeString:(NSTimeInterval)value {
    long sec = (long)floor(MAX(0, value));
    return [NSString stringWithFormat:@"%ld:%02ld", sec / 60, sec % 60];
}
- (void)refresh {
    if (!self.player) return;
    double duration = MAX(0, self.player.duration);
    double position = MIN(duration, MAX(0, self.player.currentPosition));
    self.progress.doubleValue = position;
    self.clock.stringValue = [NSString stringWithFormat:@"%@ / %@", [self timeString:position], [self timeString:duration]];
    self.playButton.title = self.player.isPlaying ? @"Pause" : @"Play";
}
- (void)stopTimer {
    [self.timer invalidate];
    self.timer = nil;
}
- (void)pausePlayback {
    self.playID++;
    [self.player stop];
    [self stopTimer];
    [self refresh];
}
- (void)startPlayback {
    if (!self.player || self.player.isPlaying) return;
    if (self.player.currentPosition >= self.player.duration - 0.001) self.player.currentPosition = 0;
    NSUInteger playID = ++self.playID;
    __weak typeof(self) weakSelf = self;
    [self.player play:^{
        dispatch_async(dispatch_get_main_queue(), ^{
            typeof(self) self = weakSelf;
            if (!self || playID != self.playID) return;
            [self stopTimer];
            self.player.currentPosition = self.player.duration;
            [self refresh];
        });
    }];
    [self stopTimer];
    self.timer = [NSTimer timerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        typeof(self) self = weakSelf;
        if (!self) { [timer invalidate]; return; }
        [self refresh];
    }];
    [[NSRunLoop mainRunLoop] addTimer:self.timer forMode:NSRunLoopCommonModes];
    [self refresh];
}
- (void)togglePlayback:(id)sender {
    self.shouldAutoplay = NO;
    if (self.player.isPlaying) [self pausePlayback]; else [self startPlayback];
}
- (void)seek:(NSSlider *)sender {
    if (!self.player) return;
    self.player.currentPosition = MIN(self.player.duration, MAX(0, sender.doubleValue));
    [self refresh];
}
- (void)viewDidAppear {
    [super viewDidAppear];
    self.visible = YES;
    if (self.shouldAutoplay && self.player) {
        self.shouldAutoplay = NO;
        [self startPlayback];
    }
}
- (void)viewWillDisappear {
    self.visible = NO;
    self.shouldAutoplay = NO;
    [self pausePlayback];
    [super viewWillDisappear];
}
- (void)preparePreviewOfFileAtURL:(NSURL *)url completionHandler:(void (^)(NSError * _Nullable))handler {
    (void)self.view;
    [self pausePlayback];
    self.player = nil;
    self.filename.stringValue = url.lastPathComponent;
    self.status.stringValue = @"Loading MIDI…";
    self.playButton.enabled = NO;
    self.progress.enabled = NO;
    self.progress.doubleValue = 0;
    self.clock.stringValue = @"0:00 / 0:00";
    self.shouldAutoplay = YES;
    NSUInteger loadID = ++self.loadID;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        @autoreleasepool {
            NSError *error = nil;
            BOOL scoped = [url startAccessingSecurityScopedResource];
            NSData *data = [NSData dataWithContentsOfURL:url options:0 error:&error];
            if (scoped) [url stopAccessingSecurityScopedResource];
            AVMIDIPlayer *player = data ? [[AVMIDIPlayer alloc] initWithData:data soundBankURL:nil error:&error] : nil;
            if (player) [player prepareToPlay];
            dispatch_async(dispatch_get_main_queue(), ^{
                if (loadID != self.loadID) { handler(nil); return; }
                self.player = player;
                if (!player || !isfinite(player.duration) || player.duration <= 0) {
                    self.status.stringValue = @"Unable to play this MIDI file.";
                    self.shouldAutoplay = NO;
                    handler(nil);
                    return;
                }
                self.status.stringValue = @"MIDI audio · General MIDI";
                self.progress.maxValue = player.duration;
                self.progress.enabled = YES;
                self.playButton.enabled = YES;
                [self refresh];
                handler(nil);
                if (self.visible && self.shouldAutoplay) {
                    self.shouldAutoplay = NO;
                    [self startPlayback];
                }
            });
        }
    });
}
- (void)dealloc {
    [_timer invalidate];
    [_player stop];
}
@end
