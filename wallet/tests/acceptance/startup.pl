#!/usr/bin/perl
# startup.pl <log> <program> <arguments>: starts the program and writes down when it was started and when it answered. Input
# goes to the program directly. Perl, because it starts in a few milliseconds and is on every Mac and Linux.
use strict;
use warnings;
use IO::Handle;
use Time::HiRes qw(time);

my $path = shift @ARGV;
open(my $log, '>>', $path) or die;
$log->autoflush(1);
printf $log "%.0f start\n", time * 1000;
pipe(my $out, my $in) or die;
my $child = fork() // die;
if (!$child) {
    close $out;
    open(STDOUT, '>&', $in) or die;
    exec { $ARGV[0] } @ARGV or die;
}
close $in;
while (sysread($out, my $part, 65536)) {
    printf $log "%.0f answer\n", time * 1000;
    syswrite(STDOUT, $part) // last;
}
waitpid($child, 0);
